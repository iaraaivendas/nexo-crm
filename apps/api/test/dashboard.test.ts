import { randomUUID } from "node:crypto";
import * as schema from "@nexo/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, memberSession, seedOrganization, type TestContext } from "./helpers.ts";

const MIN = 60_000;
const DAY = 86_400_000;

let ctx: TestContext;
let orgId: string;
let admin: { cookie: string; userId: string };
let connId: string;

beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp();
  orgId = (await seedOrganization(ctx.db, { plan: "profissional" })).id;
  admin = await memberSession(ctx, orgId, "admin@exemplo.com", "admin");
  const [conn] = await schema.withOrg(ctx.db, orgId, (tx) =>
    tx
      .insert(schema.whatsappConnections)
      .values({ organizationId: orgId, instanceName: "nexo-dev", status: "connected" })
      .returning(),
  );
  connId = conn?.id ?? "";
});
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

const dashboard = async (from: Date, to: Date, extra = "") => {
  const res = await req(
    "GET",
    `/api/org/dashboard?from=${from.toISOString()}&to=${to.toISOString()}${extra}`,
  );
  expect(res.statusCode).toBe(200);
  return res.json();
};

const org = <T>(fn: (tx: schema.Tx) => Promise<T>) => schema.withOrg(ctx.db, orgId, fn);

let phoneSeq = 0;
async function contact(name: string, createdAt?: Date) {
  phoneSeq += 1;
  const [c] = await org((tx) =>
    tx
      .insert(schema.contacts)
      .values({
        organizationId: orgId,
        name,
        phone: `+55519000${String(phoneSeq).padStart(5, "0")}`,
        ...(createdAt && { createdAt }),
      })
      .returning(),
  );
  if (!c) throw new Error("sem contato");
  return c;
}

type Msg = { at: Date; direction: "in" | "out"; author: schema.MessageAuthor };
async function conversation(
  name: string,
  opts: {
    awaitingSince?: Date | null;
    aiHandling?: boolean;
    assignedTo?: string | null;
    messages: Msg[];
  },
) {
  const c = await contact(name);
  return org(async (tx) => {
    const [conv] = await tx
      .insert(schema.conversations)
      .values({
        organizationId: orgId,
        connectionId: connId,
        contactId: c.id,
        awaitingSince: opts.awaitingSince ?? null,
        aiHandling: opts.aiHandling ?? false,
        assignedTo: opts.assignedTo ?? null,
        lastMessageAt: opts.messages.at(-1)?.at ?? null,
        lastMessagePreview: "última",
      })
      .returning();
    if (!conv) throw new Error("sem conversa");
    if (opts.messages.length > 0) {
      await tx.insert(schema.messages).values(
        opts.messages.map((m) => ({
          organizationId: orgId,
          conversationId: conv.id,
          connectionId: connId,
          waMessageId: randomUUID(),
          direction: m.direction,
          author: m.author,
          type: "text" as const,
          text: "oi",
          sentAt: m.at,
        })),
      );
    }
    return { contact: c, conv };
  });
}

const handoff = (contactId: string, at: Date) =>
  org((tx) =>
    tx.insert(schema.timelineEvents).values({
      organizationId: orgId,
      contactId,
      type: "handoff",
      author: "agent:ana",
      occurredAt: at,
      data: { active: true, to: "Recepção", reason: "agendamento" },
    }),
  );

describe("painel", () => {
  it("cartões: aguardando humano, conversas, 1ª resposta, resposta após handoff e delta", async () => {
    const now = Date.now();
    const ago = (min: number) => new Date(now - min * MIN);
    const agent = "agent:ana" as const;
    const human = `user:${admin.userId}` as const;
    // Em handoff há 20 min, sem resposta humana.
    const a = await conversation("Ana em handoff", {
      awaitingSince: ago(20),
      messages: [
        { at: ago(30), direction: "in", author: "contact" },
        { at: ago(29), direction: "out", author: agent },
        { at: ago(20), direction: "in", author: "contact" },
      ],
    });
    await handoff(a.contact.id, ago(20));
    // Respondida pela Ana, que continua conduzindo.
    await conversation("Conduzida pela Ana", {
      aiHandling: true,
      messages: [
        { at: ago(60), direction: "in", author: "contact" },
        { at: new Date(now - 59.5 * MIN), direction: "out", author: agent },
      ],
    });
    // Fora do funil, respondida por uma pessoa 3 min depois do handoff.
    const c = await conversation("Fora do funil", {
      assignedTo: admin.userId,
      messages: [
        { at: ago(40), direction: "in", author: "contact" },
        { at: ago(38), direction: "out", author: human },
      ],
    });
    await handoff(c.contact.id, ago(41));
    // Falou há 5 min: ainda não conta como aguardando.
    await conversation("Recente", {
      awaitingSince: ago(5),
      messages: [{ at: ago(5), direction: "in", author: "contact" }],
    });
    for (let i = 0; i < 5; i += 1) await contact(`Antigo ${i}`, new Date(now - 10 * DAY));

    const d = await dashboard(new Date(now - 7 * DAY), new Date(now + MIN));
    expect(d.cards.awaitingHuman).toEqual({ value: 1, previous: null, delta: null });
    expect(d.awaitingHumanList).toEqual([
      {
        conversationId: a.conv.id,
        contact: { id: a.contact.id, name: "Ana em handoff" },
        lastMessageText: "última",
        waitingSince: ago(20).toISOString(),
      },
    ]);
    expect(d.cards.openConversations).toEqual({
      value: 4,
      previous: null,
      delta: null,
      unassigned: 3,
    });
    expect(d.cards.newContacts).toEqual({ value: 4, previous: 5, delta: -0.2 });
    // 1ª resposta: 60 s, 30 s e 120 s; a conversa recente ainda não teve resposta.
    expect(d.cards.firstResponseMedianSec).toMatchObject({ value: 60, previous: null });
    expect(d.cards.humanAfterHandoffMedianSec).toMatchObject({ value: 180, handoffs: 2 });
    const weekly = d.messagesByAuthorWeekly as { agent: number; humans: number }[];
    expect(weekly.reduce((s, w) => s + w.agent, 0)).toBe(2);
    expect(weekly.reduce((s, w) => s + w.humans, 0)).toBe(1);
  });

  it("funil com entradas, conversão e cards agora; vendas fechadas do período", async () => {
    const pipeline = (await req("POST", "/api/org/pipelines", { name: "Vendas" })).json();
    const byKey = (key: string) =>
      (pipeline.stages as { id: string; key: string }[]).find((s) => s.key === key);
    const stages = await req("PUT", `/api/org/pipelines/${pipeline.id}/stages`, [
      {
        id: byKey("novo")?.id,
        name: "Novo",
        key: "novo",
        color: "#9FB1B1",
        order: 0,
        kind: "open",
        isInitial: true,
      },
      {
        name: "Qualificado",
        key: "qualificado",
        color: "#C9A227",
        order: 1,
        kind: "open",
        isInitial: false,
      },
      {
        id: byKey("ganho")?.id,
        name: "Ganho",
        key: "ganho",
        color: "#0E6E63",
        order: 2,
        kind: "won",
        isInitial: false,
      },
      {
        id: byKey("perdido")?.id,
        name: "Perdido",
        key: "perdido",
        color: "#B9C6C4",
        order: 3,
        kind: "lost",
        isInitial: false,
      },
    ]);
    expect(stages.statusCode).toBe(200);
    const ids = Object.fromEntries(
      (stages.json().stages as { id: string; key: string }[]).map((s) => [s.key, s.id]),
    );
    const deals: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const c = await contact(`Lead ${i}`);
      const res = await req("POST", "/api/org/deals", { pipelineId: pipeline.id, contactId: c.id });
      deals.push(res.json().id);
    }
    const move = async (id: string | undefined, stageId: string | undefined, value?: number) => {
      const res = await req("PATCH", `/api/org/deals/${id}`, {
        stageId,
        ...(value !== undefined && { value }),
      });
      expect(res.statusCode).toBe(200);
    };
    await move(deals[0], ids.qualificado);
    await move(deals[1], ids.qualificado);
    await move(deals[0], ids.ganho, 1500);
    await move(deals[2], ids.perdido);

    const now = Date.now();
    const d = await dashboard(new Date(now - DAY), new Date(now + MIN));
    expect(d.pipeline).toEqual({ id: pipeline.id, name: "Vendas" });
    expect(
      (d.funnel as Record<string, unknown>[]).map((s) => [
        s.stageKey,
        s.entered,
        s.exited,
        s.now,
        s.conversionFromPrevious,
      ]),
    ).toEqual([
      ["novo", 4, 3, 1, null],
      ["qualificado", 2, 1, 1, 0.5],
      ["ganho", 1, 0, 1, 0.5],
      ["perdido", 1, 0, 1, null],
    ]);
    expect(d.cards.wonValue).toEqual({ value: 1500, previous: 0, delta: null, count: 1 });
  });

  it("agenda: por estado, por unidade, comparecimento, próximos e filtro de unidade", async () => {
    const now = Date.now();
    const c = await contact("Paciente");
    const [centro, sul] = await org((tx) =>
      tx
        .insert(schema.locations)
        .values([
          { organizationId: orgId, name: "Centro" },
          { organizationId: orgId, name: "Sul" },
        ])
        .returning(),
    );
    const base = {
      organizationId: orgId,
      contactId: c.id,
      professionalId: admin.userId,
      durationMin: 60,
      subject: "Avaliação",
    };
    const [upcoming] = await org((tx) =>
      tx
        .insert(schema.appointments)
        .values([
          {
            ...base,
            locationId: centro?.id ?? "",
            startsAt: new Date(now + 2 * 3_600_000),
            status: "confirmado",
          },
          {
            ...base,
            locationId: centro?.id ?? "",
            startsAt: new Date(now - 2 * DAY),
            status: "realizado",
          },
          {
            ...base,
            locationId: centro?.id ?? "",
            startsAt: new Date(now - 3 * DAY),
            status: "realizado",
          },
          {
            ...base,
            locationId: sul?.id ?? "",
            startsAt: new Date(now - 2 * DAY),
            status: "nao_compareceu",
          },
          {
            ...base,
            locationId: sul?.id ?? "",
            startsAt: new Date(now - DAY),
            status: "cancelado",
          },
        ])
        .returning(),
    );
    const from = new Date(now - 7 * DAY);
    const to = new Date(now + DAY);
    const d = await dashboard(from, to);
    expect(d.cards.appointments).toMatchObject({ value: 4, confirmed: 3 });
    expect(d.cards.attendanceRate.value).toBeCloseTo(2 / 3);
    expect(d.cards.attendanceRate.noShow).toBe(1);
    expect(d.appointmentsByStatus).toEqual([
      { status: "pre_reservado", count: 0 },
      { status: "confirmado", count: 1 },
      { status: "realizado", count: 2 },
      { status: "nao_compareceu", count: 1 },
      { status: "cancelado", count: 1 },
    ]);
    expect(d.appointmentsByLocation).toEqual([
      { locationId: centro?.id, name: "Centro", count: 3 },
      { locationId: sul?.id, name: "Sul", count: 1 },
    ]);
    expect((d.upcomingAppointments as { id: string }[]).map((a) => a.id)).toEqual([upcoming?.id]);

    const onlySul = await dashboard(from, to, `&locationId=${sul?.id}`);
    expect(onlySul.cards.appointments).toMatchObject({ value: 1, confirmed: 0 });
    expect(onlySul.upcomingAppointments).toEqual([]);
  });

  it("leads por dia no fuso da organização, com os dias vazios", async () => {
    // 01/12 a 03/12 em São Paulo (UTC-3), fim exclusivo.
    await contact("Dia 1", new Date("2026-12-01T12:00:00Z"));
    await contact("Dia 2 à noite", new Date("2026-12-03T02:59:00Z"));
    await contact("Fora", new Date("2026-12-04T03:00:00Z"));
    const d = await dashboard(new Date("2026-12-01T03:00:00Z"), new Date("2026-12-04T03:00:00Z"));
    expect(d.leadsPerDay).toEqual([
      { date: "2026-12-01", count: 1 },
      { date: "2026-12-02", count: 1 },
      { date: "2026-12-03", count: 0 },
    ]);
    expect(d.previous).toEqual({
      from: "2026-11-28T03:00:00.000Z",
      to: "2026-12-01T03:00:00.000Z",
    });
  });

  it("valida o período e vale para qualquer papel", async () => {
    const user = await memberSession(ctx, orgId, "usuario@exemplo.com", "usuario");
    const now = new Date();
    const bad = await req(
      "GET",
      `/api/org/dashboard?from=${now.toISOString()}&to=${new Date(now.getTime() - DAY).toISOString()}`,
    );
    expect(bad.statusCode).toBe(422);
    const ok = await req("GET", "/api/org/dashboard", undefined, user.cookie);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().pipeline).toBeNull();
  });

  it("funil inexistente ou de outra organização cai no funil padrão", async () => {
    const vendas = (await req("POST", "/api/org/pipelines", { name: "Vendas" })).json();
    for (const pipelineId of ["7d1f3c2e-0000-4000-8000-000000000000", "nao-e-uuid"]) {
      const res = await req("GET", `/api/org/dashboard?pipelineId=${pipelineId}`);
      expect(res.statusCode).toBe(200);
      expect(res.json().pipeline).toEqual({ id: vendas.id, name: "Vendas" });
    }
  });

  it("semanas sem mensagem aparecem com zero", async () => {
    // 03/03/2031 é segunda-feira; três semanas inteiras no fuso de São Paulo.
    const d = await dashboard(
      new Date("2031-03-03T03:00:00.000Z"),
      new Date("2031-03-24T03:00:00.000Z"),
    );
    expect(d.messagesByAuthorWeekly).toEqual([
      { week: "2031-03-03", agent: 0, humans: 0 },
      { week: "2031-03-10", agent: 0, humans: 0 },
      { week: "2031-03-17", agent: 0, humans: 0 },
    ]);
  });

  it("responde em menos de 2 s com 10 000 mensagens", async () => {
    const now = Date.now();
    for (let i = 0; i < 50; i += 1) {
      const msgs: Msg[] = [];
      for (let j = 0; j < 200; j += 1) {
        msgs.push({
          at: new Date(now - (i * 200 + j) * MIN),
          direction: j % 2 === 0 ? "in" : "out",
          author: j % 2 === 0 ? "contact" : j % 4 === 1 ? "agent:ana" : `user:${admin.userId}`,
        });
      }
      await conversation(`Volume ${i}`, { messages: msgs });
    }
    const started = performance.now();
    await dashboard(new Date(now - 30 * DAY), new Date(now + MIN));
    expect(performance.now() - started).toBeLessThan(2000);
  }, 120_000);
});
