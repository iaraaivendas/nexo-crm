import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, memberSession, seedOrganization, type TestContext } from "./helpers.ts";

let ctx: TestContext;
let orgId: string;
let me: { cookie: string; userId: string };
let contactId: string;

async function seedContact(org: string, name: string, phone: string) {
  const [c] = await schema.withOrg(ctx.db, org, (tx) =>
    tx
      .insert(schema.contacts)
      .values({ organizationId: org, name, phone, origin: "whatsapp", tags: ["botox"] })
      .returning(),
  );
  if (!c) throw new Error("sem contato");
  return c;
}

beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp();
  orgId = (await seedOrganization(ctx.db)).id;
  me = await memberSession(ctx, orgId, "eu@exemplo.com", "usuario");
  contactId = (await seedContact(orgId, "Paciente Teste", "+5551900000001")).id;
});
afterAll(() => ctx.close());

const patch = (id: string, payload: unknown) =>
  ctx.app.inject({
    method: "PATCH",
    url: `/api/org/contacts/${id}`,
    headers: { cookie: me.cookie },
    payload: payload as Record<string, unknown>,
  });

describe("ficha do contato", () => {
  it("GET devolve a ficha com a conversa mais recente", async () => {
    const [conn] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .insert(schema.whatsappConnections)
        .values({ organizationId: orgId, instanceName: "nexo-dev", status: "connected" })
        .returning(),
    );
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.insert(schema.conversations).values({
        organizationId: orgId,
        connectionId: conn?.id,
        contactId,
        assignedTo: me.userId,
        lastMessageAt: new Date("2026-12-07T15:00:00Z"),
        lastMessagePreview: "Oi",
      }),
    );
    const res = await ctx.app.inject({
      method: "GET",
      url: `/api/org/contacts/${contactId}`,
      headers: { cookie: me.cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: contactId,
      name: "Paciente Teste",
      phone: "+5551900000001",
      email: null,
      origin: "whatsapp",
      tags: ["botox"],
      notes: null,
      fields: {},
      lastMessageAt: "2026-12-07T15:00:00.000Z",
      deal: null,
      ai: null,
      appointments: [],
      conversation: {
        status: "aberta",
        assignedTo: { id: me.userId, name: "Pessoa Teste" },
        lastMessageAt: "2026-12-07T15:00:00.000Z",
        lastMessageText: "Oi",
      },
    });
  });

  it("PATCH de tags grava edição na linha do tempo e devolve a ficha", async () => {
    const res = await patch(contactId, { tags: ["botox", "retorno"], notes: "Prefere manhã" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ tags: ["botox", "retorno"], notes: "Prefere manhã" });
    const timeline = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.timelineEvents),
    );
    expect(timeline).toHaveLength(1);
    expect(timeline[0]).toMatchObject({
      type: "edicao",
      contactId,
      author: `user:${me.userId}`,
      data: { fields: ["tags", "notes"] },
    });
  });

  it("PATCH sem mudança real não grava linha do tempo", async () => {
    await patch(contactId, { name: "Paciente Teste" });
    const timeline = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.timelineEvents),
    );
    expect(timeline).toHaveLength(0);
  });

  it("PATCH de campos do módulo IA junta com os existentes", async () => {
    await patch(contactId, { fields: { procedimento: "Botox" } });
    const res = await patch(contactId, { fields: { temperatura: "quente" } });
    expect(res.json().fields).toEqual({ procedimento: "Botox", temperatura: "quente" });
  });

  it("PATCH de contato de outra organização → 404", async () => {
    const other = await seedOrganization(ctx.db);
    const foreign = await seedContact(other.id, "Alheio", "+5551900000009");
    expect((await patch(foreign.id, { name: "Invasão" })).statusCode).toBe(404);
    const [still] = await schema.withSuperadmin(ctx.db, (tx) =>
      tx.select().from(schema.contacts).where(eq(schema.contacts.id, foreign.id)),
    );
    expect(still?.name).toBe("Alheio");
  });

  it("PATCH com nome vazio ou e-mail inválido → 422", async () => {
    expect((await patch(contactId, { name: " " })).statusCode).toBe(422);
    expect((await patch(contactId, { email: "não-é-email" })).statusCode).toBe(422);
  });

  it("PATCH de telefone normaliza, grava na linha do tempo e recusa inválido ou de outro contato", async () => {
    const res = await patch(contactId, { phone: "(51) 99623-3390" });
    expect(res.statusCode).toBe(200);
    expect(res.json().phone).toBe("+5551996233390");
    const [ev] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.timelineEvents).where(eq(schema.timelineEvents.contactId, contactId)),
    );
    expect(ev?.data).toEqual({ fields: ["phone"] });

    expect((await patch(contactId, { phone: "123" })).statusCode).toBe(422);
    const other = await seedContact(orgId, "Outro", "+5551900000002");
    const dup = await patch(contactId, { phone: "+55 51 90000-0002" });
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toEqual({ error: "duplicate", existingId: other.id });
  });

  it("PATCH de telefone de contato que já conversa no WhatsApp → 409, o número é o da conversa", async () => {
    const [conn] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .insert(schema.whatsappConnections)
        .values({ organizationId: orgId, instanceName: "nexo-dev", status: "connected" })
        .returning(),
    );
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .insert(schema.conversations)
        .values({ organizationId: orgId, connectionId: conn?.id, contactId }),
    );
    const res = await patch(contactId, { phone: "+5551996233390" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("phone_locked");
    // o nome continua editável
    expect((await patch(contactId, { name: "Paciente Novo" })).statusCode).toBe(200);
  });
});

const get = (url: string) => ctx.app.inject({ method: "GET", url, headers: { cookie: me.cookie } });
const post = (url: string, payload?: unknown) =>
  ctx.app.inject({
    method: "POST",
    url,
    headers: { cookie: me.cookie },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });

async function seedConnection(status: schema.ConnectionStatus = "connected") {
  const [conn] = await schema.withOrg(ctx.db, orgId, (tx) =>
    tx
      .insert(schema.whatsappConnections)
      .values({ organizationId: orgId, instanceName: `nexo-${status}`, status })
      .returning(),
  );
  if (!conn) throw new Error("sem conexão");
  return conn;
}

describe("lista de contatos", () => {
  it("busca por parte do telefone, nome e e-mail; filtra por tag e origem; pagina", async () => {
    await seedContact(orgId, "Joana Lima", "+5551996233390");
    await seedContact(orgId, "Carla Dias", "+5551911112222");
    const ids = async (q: string) =>
      ((await get(`/api/org/contacts?${q}`)).json() as { items: { name: string }[] }).items.map(
        (c) => c.name,
      );
    expect(await ids("q=9623")).toEqual(["Joana Lima"]);
    expect(await ids("q=carla")).toEqual(["Carla Dias"]);
    expect((await ids("tag=botox")).sort()).toEqual(["Carla Dias", "Joana Lima", "Paciente Teste"]);
    expect(await ids("origin=instagram")).toEqual([]);

    const page = (await get("/api/org/contacts?limit=2&offset=0")).json();
    expect(page.total).toBe(3);
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toMatchObject({
      email: null,
      origin: "whatsapp",
      tags: ["botox"],
      lastMessageAt: null,
      deal: null,
    });
    const rest = (await get("/api/org/contacts?limit=2&offset=2")).json();
    expect(rest.items).toHaveLength(1);
  });
});

describe("valores em uso para os filtros", () => {
  it("tags e origens com contagem, mais usadas primeiro, sem origem vazia e só da organização", async () => {
    const insert = (org: string, phone: string, origin: string | null, tags: string[]) =>
      schema.withOrg(ctx.db, org, (tx) =>
        tx
          .insert(schema.contacts)
          .values({ organizationId: org, name: phone, phone, origin, tags }),
      );
    await insert(orgId, "+5551900000002", "instagram", ["botox", "retorno"]);
    await insert(orgId, "+5551900000003", null, ["avaliação"]);
    await insert(orgId, "+5551900000004", "", []);
    const other = (await seedOrganization(ctx.db, { name: "Outra Clínica", slug: "outra-clinica" }))
      .id;
    await insert(other, "+5551900000005", "indicação", ["botox", "fio"]);

    const res = await get("/api/org/contacts/facets");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      tags: [
        { name: "botox", count: 2 },
        { name: "avaliação", count: 1 },
        { name: "retorno", count: 1 },
      ],
      origins: [
        { name: "instagram", count: 1 },
        { name: "whatsapp", count: 1 },
      ],
    });
  });
});

describe("cadastro de contato", () => {
  it("normaliza o telefone, devolve a ficha e recusa duplicado com o id existente", async () => {
    const res = await post("/api/org/contacts", {
      name: "Joana Lima",
      phone: "(51) 99623-3390",
      email: "joana@exemplo.com",
      tags: ["lead"],
    });
    expect(res.statusCode).toBe(201);
    const created = res.json();
    expect(created).toMatchObject({
      name: "Joana Lima",
      phone: "+5551996233390",
      email: "joana@exemplo.com",
      tags: ["lead"],
      conversation: null,
      deal: null,
    });
    const dup = await post("/api/org/contacts", { name: "Outra", phone: "+55 51 99623-3390" });
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toEqual({ error: "duplicate", existingId: created.id });
    const bad = await post("/api/org/contacts", { name: "X", phone: "123" });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error).toBe("validation");
  });
});

describe("linha do tempo", () => {
  it("mensagens resumidas por conversa e dia, etapa, atribuição e edição; mais novos primeiro", async () => {
    const conn = await seedConnection();
    const [conv] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .insert(schema.conversations)
        .values({ organizationId: orgId, connectionId: conn.id, contactId })
        .returning(),
    );
    const base = {
      organizationId: orgId,
      contactId,
      conversationId: conv?.id ?? "",
      timeZone: "America/Sao_Paulo",
    };
    await schema.withOrg(ctx.db, orgId, async (tx) => {
      await schema.recordMessageTimeline(tx, {
        ...base,
        direction: "in",
        author: "contact",
        sentAt: new Date("2026-12-07T13:00:00Z"),
        preview: "Oi",
      });
      await schema.recordMessageTimeline(tx, {
        ...base,
        direction: "out",
        author: `user:${me.userId}`,
        sentAt: new Date("2026-12-07T13:05:00Z"),
        preview: "Olá! Como posso ajudar?",
      });
      const p = await schema.createPipeline(tx, orgId, { name: "Vendas" });
      const [deal] = await tx
        .insert(schema.deals)
        .values({
          organizationId: orgId,
          pipelineId: p.id,
          stageId: (await schema.initialStage(tx, p.id))?.id ?? "",
          contactId,
          title: "Paciente Teste",
          // o vendedor só edita o contato cujo card mais recente é dele
          assignedTo: me.userId,
        })
        .returning();
      await tx.insert(schema.timelineEvents).values({
        organizationId: orgId,
        contactId,
        dealId: deal?.id,
        type: "etapa",
        author: `user:${me.userId}`,
        occurredAt: new Date("2026-12-07T13:10:00Z"),
        data: {
          pipelineName: "Vendas",
          from: null,
          to: { name: "Novo", color: "#2F6FB0" },
          fromPipelineName: null,
          note: null,
        },
      });
      await tx.insert(schema.timelineEvents).values({
        organizationId: orgId,
        contactId,
        type: "atribuicao",
        author: `user:${me.userId}`,
        occurredAt: new Date("2026-12-07T13:20:00Z"),
        data: { conversationId: conv?.id, from: null, to: me.userId },
      });
    });
    await patch(contactId, { notes: "Prefere manhã" });

    const timeline = (await get(`/api/org/contacts/${contactId}/timeline`)).json() as {
      type: string;
      author: unknown;
      data: unknown;
    }[];
    expect(timeline.map((e) => e.type)).toEqual(["edicao", "atribuicao", "etapa", "mensagem"]);
    expect(timeline[0]).toMatchObject({
      author: { type: "user", id: me.userId, name: "Pessoa Teste" },
      data: { fields: ["notes"] },
    });
    expect(timeline[1]?.data).toEqual({ to: { id: me.userId, name: "Pessoa Teste" } });
    expect(timeline[3]).toMatchObject({
      occurredAt: "2026-12-07T13:05:00.000Z",
      author: { type: "system" },
      data: {
        conversationId: conv?.id,
        count: 2,
        firstAt: "2026-12-07T13:00:00.000Z",
        lastAt: "2026-12-07T13:05:00.000Z",
        byAuthor: [
          { name: "Paciente", count: 1 },
          { name: "Pessoa Teste", count: 1 },
        ],
        lastText: "Olá! Como posso ajudar?",
      },
    });

    const filtered = (
      await get(`/api/org/contacts/${contactId}/timeline?type=etapa,mensagem`)
    ).json();
    expect(filtered.map((e: { type: string }) => e.type)).toEqual(["etapa", "mensagem"]);
    expect((await get(`/api/org/contacts/${contactId}/timeline?type=xyz`)).statusCode).toBe(422);
  });
});

describe("nova conversa pelo contato", () => {
  it("sem conexão → 409; com conexão cria na conectada e reabre a existente", async () => {
    const none = await post(`/api/org/contacts/${contactId}/conversations`);
    expect(none.statusCode).toBe(409);
    expect(none.json()).toEqual({ error: "no_connection" });

    await seedConnection("disconnected");
    const connected = await seedConnection("connected");
    const res = await post(`/api/org/contacts/${contactId}/conversations`);
    expect(res.statusCode).toBe(200);
    const conv = res.json();
    expect(conv).toMatchObject({
      contact: { id: contactId, name: "Paciente Teste" },
      status: "aberta",
      connection: { id: connected.id, status: "connected" },
    });

    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .update(schema.conversations)
        .set({ status: "resolvida" })
        .where(eq(schema.conversations.id, conv.id)),
    );
    const again = (await post(`/api/org/contacts/${contactId}/conversations`)).json();
    expect(again).toMatchObject({ id: conv.id, status: "aberta" });
  });
});

describe("o que a Ana identificou", () => {
  it("ficha mostra a seção IA e a caixa e o card mostram o handoff", async () => {
    const conn = await seedConnection();
    await schema.withOrg(ctx.db, orgId, async (tx) => {
      await tx
        .insert(schema.conversations)
        .values({ organizationId: orgId, connectionId: conn.id, contactId });
      const p = await schema.seedPipelineRa15(tx, orgId);
      await tx.insert(schema.deals).values({
        organizationId: orgId,
        pipelineId: p.id,
        stageId: (await schema.initialStage(tx, p.id))?.id ?? "",
        contactId,
        title: "Paciente Teste",
        origin: "agent",
        fields: {
          procedimento: "Botox",
          unidade: "Centro",
          temperatura: "quente",
          status_funil: "pre_reservado",
          pre_reserva: "2026-12-10T14:00",
          opt_in_followup: true,
        },
        handoff: {
          ativo: true,
          tipo: "humano",
          motivo: "pediu preço",
          destino: "Recepção",
          desde: "2026-12-07T18:00:00.000Z",
        },
        agentUpdatedAt: new Date("2026-12-07T18:00:00Z"),
      });
    });
    const handoff = {
      active: true,
      to: "Recepção",
      reason: "pediu preço",
      since: "2026-12-07T18:00:00.000Z",
    };
    const detail = (await get(`/api/org/contacts/${contactId}`)).json();
    expect(detail.ai).toEqual({
      procedimento: "Botox",
      unidade: "Centro",
      temperatura: "quente",
      statusFunil: "pre_reservado",
      handoff,
      preReserva: "2026-12-10T14:00",
      optInFollowup: true,
      updatedAt: "2026-12-07T18:00:00.000Z",
    });
    const [conversation] = (await get("/api/org/conversations")).json();
    expect(conversation.handoff).toEqual(handoff);
    const deal = (await get(`/api/org/deals/${detail.deal.id}`)).json();
    expect(deal.handoff).toEqual(handoff);
  });
});
