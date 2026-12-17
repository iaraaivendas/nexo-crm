import * as schema from "@nexo/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, seedOrganization, superadminSession, type TestContext } from "./helpers.ts";

let ctx: TestContext;
beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp({ withQueues: true });
  await ctx.queues?.evolutionEvents.obliterate({ force: true });
  await ctx.queues?.uazapiEvents.obliterate({ force: true });
});
afterAll(() => ctx.close());

describe("superadmin › saúde", () => {
  it("lista eventos com erro e reprocessar limpa o erro e reenfileira", async () => {
    const cookie = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { name: "Clínica A" });
    const [ev] = await schema.withOrg(ctx.db, org.id, (tx) =>
      tx
        .insert(schema.webhookEvents)
        .values({
          organizationId: org.id,
          source: "evolution",
          event: "messages.upsert",
          instance: "x",
          payload: {},
          error: "boom",
          attempts: 1,
        })
        .returning(),
    );

    const list = await ctx.app.inject({
      method: "GET",
      url: "/api/superadmin/health",
      headers: { cookie },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({
      events: [
        {
          id: ev?.id,
          source: "evolution",
          organization: { id: org.id, name: "Clínica A" },
          event: "messages.upsert",
          origin: "x",
          receivedAt: expect.any(String),
          processedAt: null,
          error: "boom",
        },
      ],
      connections: [],
      googleLinks: [],
      pendingEvents: { olderThanMinutes: 5, count: 0, oldestReceivedAt: null },
    });

    const re = await ctx.app.inject({
      method: "POST",
      url: `/api/superadmin/health/reprocess/${ev?.id}`,
      headers: { cookie },
    });
    expect(re.statusCode).toBe(200);
    expect(re.json()).toEqual({ id: ev?.id, processedAt: null, error: null });
    const [after] = await schema.withSuperadmin(ctx.db, (tx) =>
      tx.select().from(schema.webhookEvents),
    );
    expect(after?.error).toBeNull();
    const jobs = await ctx.queues?.evolutionEvents.getJobs(["waiting"]);
    expect(jobs?.map((j) => j.data)).toEqual([{ eventId: ev?.id }]);
  });

  it("reprocessar um evento da Uazapi reenfileira na fila da Uazapi", async () => {
    const cookie = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { name: "Clínica A" });
    const [ev] = await schema.withOrg(ctx.db, org.id, (tx) =>
      tx
        .insert(schema.webhookEvents)
        .values({
          organizationId: org.id,
          source: "uazapi",
          event: "messages",
          instance: "x",
          payload: {},
          error: "boom",
          attempts: 1,
        })
        .returning(),
    );
    const re = await ctx.app.inject({
      method: "POST",
      url: `/api/superadmin/health/reprocess/${ev?.id}`,
      headers: { cookie },
    });
    expect(re.statusCode).toBe(200);
    const uazapi = await ctx.queues?.uazapiEvents.getJobs(["waiting"]);
    expect(uazapi?.map((j) => j.data)).toEqual([{ eventId: ev?.id }]);
    const evolution = await ctx.queues?.evolutionEvents.getJobs(["waiting"]);
    expect(evolution).toHaveLength(0);
  });

  it("evento recusado na entrada da API de agentes não é reprocessado (409)", async () => {
    const cookie = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { name: "Clínica A" });
    const [ev] = await schema.withOrg(ctx.db, org.id, (tx) =>
      tx
        .insert(schema.webhookEvents)
        .values({
          organizationId: org.id,
          source: "agent_api",
          event: "lead.rejected",
          payload: {},
          error: "agent_inactive",
          processedAt: new Date(),
        })
        .returning(),
    );
    const re = await ctx.app.inject({
      method: "POST",
      url: `/api/superadmin/health/reprocess/${ev?.id}`,
      headers: { cookie },
    });
    expect(re.statusCode).toBe(409);
    expect(re.json()).toEqual({ error: "not_reprocessable" });
    const [after] = await schema.withSuperadmin(ctx.db, (tx) =>
      tx.select().from(schema.webhookEvents),
    );
    expect(after?.error).toBe("agent_inactive");
  });

  it("conta os eventos parados há mais de 5 min (job perdido ou worker parado)", async () => {
    const cookie = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { name: "Clínica A" });
    const ago = (min: number) => new Date(Date.now() - min * 60_000);
    const oldest = ago(30);
    await schema.withOrg(ctx.db, org.id, (tx) =>
      tx.insert(schema.webhookEvents).values(
        [
          { receivedAt: oldest },
          { receivedAt: ago(10) },
          { receivedAt: ago(1) },
          { receivedAt: ago(20), processedAt: ago(19) },
          { receivedAt: ago(20), error: "boom" },
        ].map((v) => ({
          organizationId: org.id,
          source: "evolution" as const,
          event: "messages.upsert",
          instance: "x",
          payload: {},
          ...v,
        })),
      ),
    );

    const res = await ctx.app.inject({
      method: "GET",
      url: "/api/superadmin/health",
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().pendingEvents).toEqual({
      olderThanMinutes: 5,
      count: 2,
      oldestReceivedAt: oldest.toISOString(),
    });
  });
});
