import { readFileSync } from "node:fs";
import * as schema from "@nexo/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, seedOrganization, type TestContext, testConfig } from "./helpers.ts";

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/evolution/${name}.json`, import.meta.url), "utf8"));

let ctx: TestContext;
beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp({ withQueues: true });
  await ctx.queues?.evolutionEvents.obliterate({ force: true });
});
afterAll(() => ctx.close());

const secret = testConfig.evolution.webhookSecret;
const post = (payload: unknown, s = secret) =>
  ctx.app.inject({ method: "POST", url: `/webhooks/evolution/${s}`, payload: payload as object });

async function connection(apikey: string | null = "APIKEY-DA-INSTANCIA") {
  const org = await seedOrganization(ctx.db, { plan: "premium" });
  await schema.withOrg(ctx.db, org.id, (tx) =>
    tx.insert(schema.whatsappConnections).values({
      organizationId: org.id,
      instanceName: "nexo-dev",
      apikeyEncrypted: apikey ? ctx.app.cipher.encrypt(apikey) : null,
    }),
  );
  return org;
}

const events = () => schema.withSuperadmin(ctx.db, (tx) => tx.select().from(schema.webhookEvents));

describe("POST /webhooks/evolution/:secret", () => {
  it("segredo errado → 404", async () => {
    await connection();
    const res = await post(fixture("connection.update"), "errado");
    expect(res.statusCode).toBe(404);
    expect(await events()).toHaveLength(0);
  });

  it("instância desconhecida → 200 e nada gravado", async () => {
    const res = await post({ ...fixture("connection.update"), instance: "desconhecida" });
    expect(res.statusCode).toBe(200);
    expect(await events()).toHaveLength(0);
  });

  it("apikey que não bate com a da conexão → 200 e descarta", async () => {
    await connection();
    const res = await post({ ...fixture("connection.update"), apikey: "OUTRA" });
    expect(res.statusCode).toBe(200);
    expect(await events()).toHaveLength(0);
  });

  it("instância conhecida → grava o bruto e enfileira 1 job", async () => {
    const org = await connection();
    const payload = fixture("messages.upsert.text");
    const res = await post(payload);
    expect(res.statusCode).toBe(200);

    const rows = await events();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organizationId: org.id,
      source: "evolution",
      event: "messages.upsert",
      instance: "nexo-dev",
      processedAt: null,
      error: null,
    });
    expect(rows[0]?.payload).toEqual(payload);

    const counts = await ctx.queues?.evolutionEvents.getJobCounts("waiting", "delayed", "active");
    expect((counts?.waiting ?? 0) + (counts?.delayed ?? 0) + (counts?.active ?? 0)).toBe(1);
    const [job] = (await ctx.queues?.evolutionEvents.getJobs(["waiting"])) ?? [];
    expect(job?.data).toEqual({ eventId: rows[0]?.id });
  });

  it("conexão sem apikey cadastrada aceita o evento", async () => {
    await connection(null);
    const res = await post(fixture("connection.update"));
    expect(res.statusCode).toBe(200);
    expect(await events()).toHaveLength(1);
  });
});
