import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { generateApiKey } from "../src/lib/api-keys.ts";
import { createTestApp, seedOrganization, type TestContext } from "./helpers.ts";

let ctx: TestContext;
let orgId: string;
let agentId: string;
let key: string;

const event = {
  event_id: "exec-123",
  telefone: "5551996233390",
  status_funil: "qualificado",
  atualizado_em: "2026-12-07T15:00:00-03:00",
  nome: "Joana Lima",
  procedimento: "Botox",
  temperatura: "quente",
  em_handoff: false,
  handoff: null,
};

beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp({ withQueues: true });
  await ctx.queues?.agentEvents.obliterate({ force: true });
  orgId = (await seedOrganization(ctx.db, { plan: "profissional" })).id;
  const generated = generateApiKey();
  key = generated.plain;
  await schema.withOrg(ctx.db, orgId, async (tx) => {
    const pipeline = await schema.seedPipelineRa15(tx, orgId);
    const [agent] = await tx
      .insert(schema.agents)
      .values({ organizationId: orgId, name: "Ana", pipelineId: pipeline.id })
      .returning();
    agentId = agent?.id ?? "";
    await tx
      .insert(schema.apiKeys)
      .values({ organizationId: orgId, agentId, prefix: generated.prefix, hash: generated.hash });
  });
});
afterAll(() => ctx.close());

const send = (payload: unknown, authorization: string | null = `Bearer ${key}`) =>
  ctx.app.inject({
    method: "POST",
    url: "/api/v1/agent/leads",
    headers: authorization ? { authorization } : {},
    payload: payload as Record<string, unknown>,
  });

describe("POST /api/v1/agent/leads", () => {
  it("sem chave ou com chave inválida → 401", async () => {
    expect((await send(event, null)).statusCode).toBe(401);
    expect((await send(event, "Bearer nexo_invalida")).statusCode).toBe(401);
    expect((await send(event, `Basic ${key}`)).statusCode).toBe(401);
  });

  it("organização no Essencial → 403 plan_limit; agente inativo → 403", async () => {
    await ctx.db
      .update(schema.organization)
      .set({ plan: "essencial" })
      .where(eq(schema.organization.id, orgId));
    const res = await send(event);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({
      error: "plan_limit",
      limit: "agentApi",
      requiredPlan: "profissional",
    });

    await ctx.db
      .update(schema.organization)
      .set({ plan: "profissional" })
      .where(eq(schema.organization.id, orgId));
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.update(schema.agents).set({ active: false }).where(eq(schema.agents.id, agentId)),
    );
    const inactive = await send(event);
    expect(inactive.statusCode).toBe(403);
    expect(inactive.json()).toEqual({ error: "agent_inactive" });
  });

  it("sem telefone → 422 com os erros", async () => {
    const { telefone: _t, ...rest } = event;
    const res = await send(rest);
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe("validation");
    expect(JSON.stringify(res.json().issues)).toContain("telefone");
  });

  it("válido → 202, grava o evento e enfileira; event_id repetido ainda 202", async () => {
    const res = await send(event);
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ received: true, event_id: "exec-123" });
    expect((await send(event)).statusCode).toBe(202);

    const rows = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.webhookEvents).where(eq(schema.webhookEvents.source, "agent_api")),
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ agentId, event: "lead.upsert", processedAt: null });
    expect(rows[0]?.payload).toMatchObject({ event_id: "exec-123", status_funil: "qualificado" });

    const jobs = (await ctx.queues?.agentEvents.getJobs(["waiting"])) ?? [];
    expect(jobs.map((j) => j.data.eventId).sort()).toEqual(rows.map((r) => r.id).sort());
  });

  it("recusa com chave válida (403/422) fica registrada com o erro e marca o agente; 401 não grava", async () => {
    expect((await send(event, "Bearer nexo_invalida")).statusCode).toBe(401);

    await ctx.db
      .update(schema.organization)
      .set({ plan: "essencial" })
      .where(eq(schema.organization.id, orgId));
    expect((await send(event)).statusCode).toBe(403);
    await ctx.db
      .update(schema.organization)
      .set({ plan: "profissional" })
      .where(eq(schema.organization.id, orgId));
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.update(schema.agents).set({ active: false }).where(eq(schema.agents.id, agentId)),
    );
    expect((await send(event)).statusCode).toBe(403);
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.update(schema.agents).set({ active: true }).where(eq(schema.agents.id, agentId)),
    );
    const { telefone: _t, ...semTelefone } = event;
    expect((await send(semTelefone)).statusCode).toBe(422);

    const rows = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .select()
        .from(schema.webhookEvents)
        .where(eq(schema.webhookEvents.source, "agent_api"))
        .orderBy(schema.webhookEvents.receivedAt),
    );
    expect(rows.map((r) => r.error)).toEqual([
      "plan_limit: agentApi",
      "agent_inactive",
      expect.stringMatching(/^validation: .*telefone/),
    ]);
    for (const row of rows) {
      expect(row).toMatchObject({ agentId, event: "lead.rejected" });
      expect(row.processedAt).not.toBeNull();
    }
    expect(rows[2]?.payload).toMatchObject({ event_id: "exec-123" });

    const [agent] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.agents).where(eq(schema.agents.id, agentId)),
    );
    expect(agent?.lastError).toBe(rows[2]?.error);
    expect((await ctx.queues?.agentEvents.getJobs(["waiting"])) ?? []).toHaveLength(0);
  });

  it("121º evento no mesmo minuto → 429 com Retry-After e nada gravado", async () => {
    for (let batch = 0; batch < 6; batch++) {
      const res = await Promise.all(
        Array.from({ length: 20 }, (_, i) => send({ ...event, event_id: `e-${batch}-${i}` })),
      );
      expect(res.every((r) => r.statusCode === 202)).toBe(true);
    }
    const blocked = await send({ ...event, event_id: "e-121" });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toMatchObject({ error: "rate_limited" });
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    const rows = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.webhookEvents).where(eq(schema.webhookEvents.source, "agent_api")),
    );
    expect(rows).toHaveLength(120);
  });

  it("grava o evento validado, sem campos desconhecidos do corpo", async () => {
    const res = await send({ ...event, lixo: "x".repeat(1000) });
    expect(res.statusCode).toBe(202);
    const [row] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.webhookEvents).where(eq(schema.webhookEvents.source, "agent_api")),
    );
    expect(row?.payload).toMatchObject({ event_id: "exec-123" });
    expect(row?.payload).not.toHaveProperty("lixo");
  });

  it("documentação OpenAPI em /api/docs", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/docs" });
    expect(res.statusCode).toBe(200);
    const doc = res.json();
    expect(doc.paths["/api/v1/agent/leads"].post).toBeDefined();
    expect(doc.components.schemas.AgentLeadEvent.required).toEqual(
      expect.arrayContaining(["event_id", "telefone", "status_funil", "atualizado_em"]),
    );
  });
});
