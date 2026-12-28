import { readFileSync } from "node:fs";
import * as schema from "@nexo/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { loggerOptions } from "../src/logger.ts";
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

  it("segredo errado é recusado antes de ler o corpo (JSON quebrado → 404, não 400)", async () => {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/webhooks/evolution/errado",
      headers: { "content-type": "application/json" },
      payload: "{ isto não é json",
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "not_found" });
  });

  it("instância desconhecida → 200 e nada gravado", async () => {
    const res = await post({ ...fixture("connection.update"), instance: "desconhecida" });
    expect(res.statusCode).toBe(200);
    expect(await events()).toHaveLength(0);
  });

  it("instância com o nome de uma conexão Uazapi → igual a desconhecida: 200, nada gravado, nada na fila", async () => {
    // Conexão Uazapi não tem apikey: sem o filtro de provedor o aviso da Evolution seria aceito
    // e gravado na organização dela.
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    await schema.withOrg(ctx.db, org.id, (tx) =>
      tx.insert(schema.whatsappConnections).values({
        organizationId: org.id,
        instanceName: "x",
        provider: "uazapi",
        credentialsEncrypted: ctx.app.cipher.encrypt("TOKEN-DA-INSTANCIA"),
      }),
    );

    const desconhecida = await post({ ...fixture("connection.update"), instance: "desconhecida" });
    const res = await post({ ...fixture("connection.update"), instance: "x" });

    expect(res.statusCode).toBe(200);
    expect(res.statusCode).toBe(desconhecida.statusCode);
    expect(res.json()).toEqual(desconhecida.json());
    expect(await events()).toHaveLength(0);
    const counts = await ctx.queues?.evolutionEvents.getJobCounts("waiting", "delayed", "active");
    expect((counts?.waiting ?? 0) + (counts?.delayed ?? 0) + (counts?.active ?? 0)).toBe(0);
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

  it("apikey nula no corpo (Evolution que não expõe a apikey) → aceita o evento", async () => {
    await connection();
    const res = await post({ ...fixture("connection.update"), apikey: null });
    expect(res.statusCode).toBe(200);
    expect(await events()).toHaveLength(1);
  });

  it("mídia grande em base64 (acima de 10 MB) é aceita", async () => {
    await connection();
    const payload = fixture("messages.upsert.text");
    payload.data.message = {
      imageMessage: { mimetype: "image/jpeg" },
      base64: "A".repeat(11 * 1024 * 1024),
    };
    const res = await post(payload);
    expect(res.statusCode).toBe(200);
    expect(await events()).toHaveLength(1);
  });

  it("o segredo da URL não vai para o log", async () => {
    const lines: string[] = [];
    const app = await buildApp(
      { db: ctx.db, config: testConfig, evolution: null, queues: null, sendMail: async () => {} },
      { logger: { ...loggerOptions, stream: { write: (line: string) => void lines.push(line) } } },
    );
    try {
      await connection();
      const res = await app.inject({
        method: "POST",
        url: `/webhooks/evolution/${secret}`,
        payload: fixture("connection.update"),
      });
      expect(res.statusCode).toBe(200);
    } finally {
      await app.close();
    }
    const log = lines.join("\n");
    expect(log).toContain("incoming request");
    expect(log).toContain("/webhooks/evolution/***");
    expect(log).not.toContain(secret);
  });
});
