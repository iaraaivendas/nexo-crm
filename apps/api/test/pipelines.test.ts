import * as schema from "@nexo/db";
import type { RealtimeEvent } from "@nexo/shared";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { RealtimeHub } from "../src/realtime/hub.ts";
import { createTestApp, memberSession, seedOrganization, type TestContext } from "./helpers.ts";

let ctx: TestContext;
let orgId: string;
let admin: { cookie: string; userId: string };
let events: RealtimeEvent[];

async function boot(plan: string) {
  if (ctx) await ctx.close();
  events = [];
  const realtime = {
    publish: async (_org: string, event: RealtimeEvent) => {
      events.push(event);
    },
  } as unknown as RealtimeHub;
  ctx = await createTestApp({ realtime });
  orgId = (await seedOrganization(ctx.db, { plan })).id;
  admin = await memberSession(ctx, orgId, "admin@exemplo.com", "admin");
}
afterAll(() => ctx.close());

const req = (
  method: "GET" | "POST" | "PATCH" | "PUT",
  url: string,
  payload?: unknown,
  cookie = admin.cookie,
) =>
  ctx.app.inject({
    method,
    url,
    headers: { cookie },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });

const createPipeline = async (name: string) => {
  const res = await req("POST", "/api/org/pipelines", { name });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string; stages: { id: string; key: string; name: string }[] };
};

async function seedContact(name = "Paciente", phone = "+5551900000001") {
  const [c] = await schema.withOrg(ctx.db, orgId, (tx) =>
    tx.insert(schema.contacts).values({ organizationId: orgId, name, phone }).returning(),
  );
  if (!c) throw new Error("sem contato");
  return c;
}

describe("funis", () => {
  beforeEach(() => boot("essencial"));

  it("o primeiro funil nasce padrão com Novo, Ganho e Perdido", async () => {
    const p = await createPipeline("Vendas");
    expect(p).toMatchObject({
      name: "Vendas",
      isDefault: true,
      autoCreateDeals: false,
      archivedAt: null,
      readOnly: false,
      usedByAgent: false,
      dealCount: 0,
    });
    expect(p.stages).toMatchObject([
      { key: "novo", name: "Novo", kind: "open", isInitial: true, usedByAgent: false, order: 0 },
      { key: "ganho", kind: "won", isInitial: false },
      { key: "perdido", kind: "lost", isInitial: false },
    ]);
    const second = await createPipeline("Pós-venda");
    expect(second).toMatchObject({ isDefault: false });
  });

  it("3º funil no Essencial → 403 plan_limit pedindo o Profissional", async () => {
    await createPipeline("A");
    await createPipeline("B");
    const res = await req("POST", "/api/org/pipelines", { name: "C" });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({
      error: "plan_limit",
      limit: "pipelines",
      requiredPlan: "profissional",
    });
  });

  it("funis criados ao mesmo tempo não passam do limite do plano", async () => {
    const res = await Promise.all(
      ["A", "B", "C", "D", "E"].map((name) => req("POST", "/api/org/pipelines", { name })),
    );
    expect(res.filter((r) => r.statusCode === 201)).toHaveLength(2);
    const refused = res.filter((r) => r.statusCode !== 201);
    expect(refused).toHaveLength(3);
    for (const r of refused) expect(r.json()).toMatchObject({ error: "plan_limit" });
    const active = await schema.withOrg(ctx.db, orgId, (tx) => tx.select().from(schema.pipelines));
    expect(active.filter((p) => !p.archivedAt)).toHaveLength(2);
  });

  it("arquivado não conta no limite; desarquivar além do limite → 403", async () => {
    await createPipeline("A");
    const b = await createPipeline("B");
    const arch = await req("PATCH", `/api/org/pipelines/${b.id}`, {
      archivedAt: new Date().toISOString(),
    });
    expect(arch.statusCode).toBe(200);
    expect(arch.json().archivedAt).not.toBeNull();
    await createPipeline("C");
    const back = await req("PATCH", `/api/org/pipelines/${b.id}`, { archivedAt: null });
    expect(back.statusCode).toBe(403);
    expect(back.json()).toMatchObject({ error: "plan_limit", limit: "pipelines" });
  });

  it("arquivar o padrão → 409 default_pipeline; trocar o padrão desmarca o anterior", async () => {
    const a = await createPipeline("A");
    const b = await createPipeline("B");
    const res = await req("PATCH", `/api/org/pipelines/${a.id}`, {
      archivedAt: new Date().toISOString(),
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "default_pipeline" });
    const swap = await req("PATCH", `/api/org/pipelines/${b.id}`, {
      isDefault: true,
      autoCreateDeals: true,
    });
    expect(swap.json()).toMatchObject({ isDefault: true, autoCreateDeals: true });
    const list = (await req("GET", "/api/org/pipelines")).json() as {
      id: string;
      isDefault: boolean;
    }[];
    expect(list.find((p) => p.id === a.id)?.isDefault).toBe(false);
  });

  it("só admin cria e edita funil", async () => {
    const user = await memberSession(ctx, orgId, "usuario@exemplo.com", "usuario");
    const res = await req("POST", "/api/org/pipelines", { name: "X" }, user.cookie);
    expect(res.statusCode).toBe(403);
    expect((await req("GET", "/api/org/pipelines", undefined, user.cookie)).statusCode).toBe(200);
  });

  it("PUT etapas: renomeia, cria, reordena; acima do limite → 403", async () => {
    const p = await createPipeline("Vendas");
    const [novo, ganho, perdido] = p.stages;
    const res = await req("PUT", `/api/org/pipelines/${p.id}/stages`, [
      {
        id: novo?.id,
        name: "Entrada",
        key: "novo",
        color: "#111111",
        order: 0,
        kind: "open",
        isInitial: true,
      },
      {
        name: "Proposta",
        key: "proposta",
        color: "#222222",
        order: 1,
        kind: "open",
        isInitial: false,
      },
      {
        id: ganho?.id,
        name: "Ganho",
        key: "ganho",
        color: "#0E6E63",
        order: 2,
        kind: "won",
        isInitial: false,
      },
      {
        id: perdido?.id,
        name: "Perdido",
        key: "perdido",
        color: "#B9C6C4",
        order: 3,
        kind: "lost",
        isInitial: false,
      },
    ]);
    expect(res.statusCode).toBe(200);
    expect(res.json().stages.map((s: { key: string; name: string }) => s.name)).toEqual([
      "Entrada",
      "Proposta",
      "Ganho",
      "Perdido",
    ]);

    const many = Array.from({ length: 13 }, (_, i) => ({
      name: `E${i}`,
      key: `e${i}`,
      color: "#000000",
      order: i,
      kind: "open",
      isInitial: i === 0,
    }));
    const over = await req("PUT", `/api/org/pipelines/${p.id}/stages`, many);
    expect(over.statusCode).toBe(403);
    expect(over.json()).toEqual({
      error: "plan_limit",
      limit: "stagesPerPipeline",
      requiredPlan: "profissional",
    });
  });

  it("remover etapa usada por agente → 409 stage_in_use; com cards → 409 stage_has_deals", async () => {
    const p = await createPipeline("Vendas");
    const [novo, ganho, perdido] = p.stages;
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.insert(schema.agents).values({
        organizationId: orgId,
        name: "Ana",
        pipelineId: p.id,
        stageMap: { fechado: "ganho" },
      }),
    );
    const listed = (await req("GET", "/api/org/pipelines")).json()[0];
    expect(listed.usedByAgent).toBe(true);
    expect(
      listed.stages.map((s: { key: string; usedByAgent: boolean }) => [s.key, s.usedByAgent]),
    ).toEqual([
      ["novo", false],
      ["ganho", true],
      ["perdido", false],
    ]);

    const keep = (s: typeof novo) => ({
      ...s,
      color: "#000000",
      kind: "open",
      isInitial: s?.key === "novo",
    });
    const withoutWon = await req("PUT", `/api/org/pipelines/${p.id}/stages`, [
      keep(novo),
      { ...keep(perdido), kind: "lost", order: 1 },
    ]);
    expect(withoutWon.statusCode).toBe(409);
    expect(withoutWon.json()).toEqual({ error: "stage_in_use", stageId: ganho?.id });

    const contact = await seedContact();
    const deal = await req("POST", "/api/org/deals", {
      pipelineId: p.id,
      stageId: perdido?.id,
      contactId: contact.id,
    });
    expect(deal.statusCode).toBe(201);
    const withoutLost = await req("PUT", `/api/org/pipelines/${p.id}/stages`, [
      keep(novo),
      { ...keep(ganho), kind: "won", order: 1 },
    ]);
    expect(withoutLost.statusCode).toBe(409);
    expect(withoutLost.json()).toEqual({
      error: "stage_has_deals",
      stageId: perdido?.id,
      count: 1,
    });
  });
});

describe("rebaixamento de plano", () => {
  beforeEach(() => boot("premium"));

  it("Premium com 4 funis vira Essencial: 2 só leitura, card automático segue no padrão", async () => {
    const ids: string[] = [];
    for (const name of ["Padrão", "B", "C", "D"]) ids.push((await createPipeline(name)).id);
    await req("PATCH", `/api/org/pipelines/${ids[0]}`, { autoCreateDeals: true });
    await ctx.db
      .update(schema.organization)
      .set({ plan: "essencial" })
      .where(eq(schema.organization.id, orgId));

    const list = (await req("GET", "/api/org/pipelines")).json() as {
      id: string;
      readOnly: boolean;
    }[];
    expect(list).toHaveLength(4);
    expect(list.filter((p) => p.readOnly).map((p) => p.id)).toEqual([ids[2], ids[3]]);

    const ro = await req("PATCH", `/api/org/pipelines/${ids[3]}`, { name: "Novo nome" });
    expect(ro.statusCode).toBe(403);
    expect(ro.json()).toEqual({ error: "read_only" });
    const stages = await req("PUT", `/api/org/pipelines/${ids[3]}/stages`, []);
    expect(stages.statusCode).toBe(403);

    const contact = await seedContact();
    const blocked = await req("POST", "/api/org/deals", {
      pipelineId: ids[2],
      contactId: contact.id,
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toEqual({ error: "read_only" });

    const auto = await schema.withOrg(ctx.db, orgId, async (tx) => {
      const [conn] = await tx
        .insert(schema.whatsappConnections)
        .values({ organizationId: orgId, instanceName: "nexo-dev" })
        .returning();
      const [cv] = await tx
        .insert(schema.conversations)
        .values({ organizationId: orgId, contactId: contact.id, connectionId: conn?.id ?? "" })
        .returning();
      return schema.ensureAutoDeal(tx, orgId, contact.id, cv?.id ?? "");
    });
    expect(auto?.pipelineId).toBe(ids[0]);

    const archive = await req("PATCH", `/api/org/pipelines/${ids[3]}`, {
      archivedAt: new Date().toISOString(),
    });
    expect(archive.statusCode).toBe(200);
    const after = (await req("GET", "/api/org/pipelines")).json() as {
      id: string;
      readOnly: boolean;
    }[];
    expect(after.filter((p) => p.readOnly).map((p) => p.id)).toEqual([ids[2]]);
  });
});

describe("cards", () => {
  beforeEach(() => boot("profissional"));

  it("fechar o card à mão tira a IA da conversa e avisa a conversa em tempo real", async () => {
    const vendas = await createPipeline("Vendas");
    const contact = await seedContact("Rita", "+5551977776666");
    const conversationId = await schema.withOrg(ctx.db, orgId, async (tx) => {
      const [conn] = await tx
        .insert(schema.whatsappConnections)
        .values({ organizationId: orgId, instanceName: "nexo-dev" })
        .returning();
      const [cv] = await tx
        .insert(schema.conversations)
        .values({
          organizationId: orgId,
          contactId: contact.id,
          connectionId: conn?.id ?? "",
          aiHandling: true,
        })
        .returning();
      return cv?.id ?? "";
    });
    const deal = (
      await req("POST", "/api/org/deals", { pipelineId: vendas.id, contactId: contact.id })
    ).json();
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.update(schema.deals).set({ conversationId }).where(eq(schema.deals.id, deal.id)),
    );
    const won = vendas.stages.find((s) => s.key === "ganho");
    events.length = 0;
    expect((await req("PATCH", `/api/org/deals/${deal.id}`, { stageId: won?.id })).statusCode).toBe(
      200,
    );
    expect(events).toContainEqual({ type: "conversation.updated", conversationId });
    const [cv] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.conversations).where(eq(schema.conversations.id, conversationId)),
    );
    expect(cv?.aiHandling).toBe(false);
  });

  it("cria, lista com filtros e move de funil gravando origem e destino", async () => {
    const vendas = await createPipeline("Vendas");
    const pos = await createPipeline("Pós-venda");
    const contact = await seedContact("Maria Souza", "+5551988887777");
    const created = await req("POST", "/api/org/deals", {
      pipelineId: vendas.id,
      contactId: contact.id,
      value: 1500,
      tags: ["botox"],
      assignedTo: admin.userId,
    });
    expect(created.statusCode).toBe(201);
    const deal = created.json();
    expect(deal).toMatchObject({
      pipelineId: vendas.id,
      stageId: vendas.stages[0]?.id,
      title: "Maria Souza",
      value: 1500,
      contact: { id: contact.id, name: "Maria Souza", phone: "+5551988887777", origin: null },
      conversationId: null,
      assignedTo: { id: admin.userId, name: "Pessoa Teste" },
      tags: ["botox"],
      fields: {},
      origin: "manual",
      aiHandling: false,
      handoff: null,
      lastInteractionAt: null,
      nextAppointment: null,
      unread: 0,
    });
    expect(events).toContainEqual({
      type: "deal.moved",
      dealId: deal.id,
      pipelineId: vendas.id,
      stageId: vendas.stages[0]?.id,
    });

    const list = (q: string) =>
      req("GET", `/api/org/deals?pipelineId=${vendas.id}${q}`).then((r) =>
        (r.json() as { id: string }[]).map((d) => d.id),
      );
    expect(await list("")).toEqual([deal.id]);
    expect(await list("&tag=botox")).toEqual([deal.id]);
    expect(await list("&tag=outra")).toEqual([]);
    expect(await list("&assignedTo=me")).toEqual([deal.id]);
    expect(await list("&assignedTo=none")).toEqual([]);
    expect(await list("&q=maria")).toEqual([deal.id]);
    expect(await list("&q=88887")).toEqual([deal.id]);
    expect(await list("&q=joana")).toEqual([]);

    const moved = await req("PATCH", `/api/org/deals/${deal.id}`, {
      pipelineId: pos.id,
      fields: { procedimento: "Botox" },
    });
    expect(moved.statusCode).toBe(200);
    expect(moved.json()).toMatchObject({
      pipelineId: pos.id,
      stageId: pos.stages[0]?.id,
      fields: { procedimento: "Botox" },
    });
    const timeline = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .select()
        .from(schema.timelineEvents)
        .where(
          and(eq(schema.timelineEvents.dealId, deal.id), eq(schema.timelineEvents.type, "etapa")),
        )
        .orderBy(schema.timelineEvents.occurredAt),
    );
    expect(timeline).toHaveLength(2);
    expect(timeline[1]).toMatchObject({ author: `user:${admin.userId}` });
    expect(timeline[1]?.data).toEqual({
      pipelineName: "Pós-venda",
      fromPipelineName: "Vendas",
      from: { name: "Novo", color: "#2F6FB0" },
      to: { name: "Novo", color: "#2F6FB0" },
      fromStageId: vendas.stages[0]?.id,
      toStageId: pos.stages[0]?.id,
      note: null,
    });

    const won = pos.stages.find((s) => s.key === "ganho");
    const close = await req("PATCH", `/api/org/deals/${deal.id}`, { stageId: won?.id });
    expect(close.json().stageId).toBe(won?.id);
    const [row] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.deals).where(eq(schema.deals.id, deal.id)),
    );
    expect(row?.closedAt).not.toBeNull();

    const wrong = await req("PATCH", `/api/org/deals/${deal.id}`, {
      stageId: vendas.stages[1]?.id,
    });
    expect(wrong.statusCode).toBe(422);
    expect((await req("GET", `/api/org/deals/${deal.id}`)).json().id).toBe(deal.id);
    expect(
      (await req("GET", "/api/org/deals/00000000-0000-0000-0000-000000000000")).statusCode,
    ).toBe(404);
  });

  it("caixa e ficha mostram o card do contato", async () => {
    const vendas = await createPipeline("Vendas");
    const contact = await seedContact();
    const [conn] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .insert(schema.whatsappConnections)
        .values({ organizationId: orgId, instanceName: "nexo-dev" })
        .returning(),
    );
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .insert(schema.conversations)
        .values({ organizationId: orgId, contactId: contact.id, connectionId: conn?.id ?? "" }),
    );
    const deal = (
      await req("POST", "/api/org/deals", { pipelineId: vendas.id, contactId: contact.id })
    ).json();
    expect(deal.conversationId).not.toBeNull();
    const badge = {
      id: deal.id,
      pipelineId: vendas.id,
      stageId: vendas.stages[0]?.id,
      stageName: "Novo",
      stageColor: "#2F6FB0",
    };
    const conversations = (await req("GET", "/api/org/conversations")).json();
    expect(conversations[0].deal).toEqual(badge);
    const detail = (await req("GET", `/api/org/contacts/${contact.id}`)).json();
    expect(detail.deal).toEqual({ ...badge, pipelineName: "Vendas" });
  });
});
