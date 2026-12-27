import * as schema from "@nexo/db";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import type { RealtimeHub } from "../src/realtime/hub.ts";
import {
  createTestApp,
  memberSession,
  seedOrganization,
  type TestContext,
  testConfig,
} from "./helpers.ts";

let ctx: TestContext;
let orgId: string;
let admin: { cookie: string; userId: string };
let connectionId: string;
let contactId: string;
const published: unknown[] = [];

// Exportação fictícia do Android: aviso do sistema, mensagem de várias linhas, mídia oculta,
// mensagem apagada e duas mensagens iguais no mesmo minuto.
const TXT = [
  "27/12/2026 14:00 - As mensagens e as chamadas são protegidas com a criptografia de ponta a ponta.",
  "27/12/2026 14:05 - Maria Teste: Oi, tudo bem?",
  "Queria saber o preço do botox",
  "27/12/2026 14:06 - Recepção Teste: <Mídia oculta>",
  "27/12/2026 14:07 - Recepção Teste: Posso te ligar?",
  "27/12/2026 14:08 - Maria Teste: ok",
  "27/12/2026 14:08 - Maria Teste: ok",
  "27/12/2026 14:09 - Maria Teste: Mensagem apagada",
  "31/02/2026 10:00 - Maria Teste: data impossível",
].join("\n");

const txtBody = (extra: Record<string, unknown> = {}) => ({
  format: "whatsapp",
  content: TXT,
  contactId,
  connectionId,
  clinicAuthor: "Recepção Teste",
  ...extra,
});

beforeEach(async () => {
  if (ctx) await ctx.close();
  published.length = 0;
  const realtime = {
    publish: async (_org: string, event: unknown) => {
      published.push(event);
    },
    subscribe: () => () => {},
    ready: Promise.resolve(),
    close: async () => {},
  } as unknown as RealtimeHub;
  ctx = await createTestApp({ realtime });
  orgId = (await seedOrganization(ctx.db)).id;
  admin = await memberSession(ctx, orgId, "admin@exemplo.com", "admin");
  const [conn] = await schema.withOrg(ctx.db, orgId, (tx) =>
    tx
      .insert(schema.whatsappConnections)
      .values({ organizationId: orgId, instanceName: "nexo-dev", status: "connected" })
      .returning(),
  );
  connectionId = conn?.id ?? "";
  const [c] = await schema.withOrg(ctx.db, orgId, (tx) =>
    tx
      .insert(schema.contacts)
      .values({ organizationId: orgId, name: "Maria Teste", phone: "+5551990000001" })
      .returning(),
  );
  contactId = c?.id ?? "";
});
afterAll(() => ctx.close());

const post = (path: string, payload: unknown, cookie = admin.cookie, app = ctx.app) =>
  app.inject({
    method: "POST",
    url: `/api/org/imports/history${path}`,
    headers: { cookie },
    payload: payload as Record<string, unknown>,
  });

const snapshot = (org = orgId) =>
  schema.withOrg(ctx.db, org, async (tx) => ({
    contacts: await tx.select().from(schema.contacts).orderBy(asc(schema.contacts.phone)),
    conversations: await tx.select().from(schema.conversations),
    messages: await tx
      .select()
      .from(schema.messages)
      .orderBy(asc(schema.messages.sentAt), asc(schema.messages.waMessageId)),
    deals: await tx.select().from(schema.deals),
  }));

describe("histórico do WhatsApp (.txt)", () => {
  it("prévia conta as novas, os avisos do sistema e as recusadas, sem gravar", async () => {
    const res = await post("/preview", txtBody());
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      totals: { novas: 5, repetidas: 0, sistema: 2, recusadas: 1 },
      conversations: { novas: 1, existentes: 0 },
      contactsToCreate: 0,
      refused: [{ line: 9, reason: "Data inválida" }],
    });
    const s = await snapshot();
    expect(s.messages).toHaveLength(0);
    expect(s.conversations).toHaveLength(0);
  });

  it("grava sem deixar não lida nem aguardando, sem card, sem som e sem enviar nada", async () => {
    const res = await post("", txtBody());
    expect(res.statusCode).toBe(200);
    expect(res.json().totals).toEqual({ novas: 5, repetidas: 0, sistema: 2, recusadas: 1 });

    const s = await snapshot();
    expect(s.conversations).toHaveLength(1);
    expect(s.conversations[0]).toMatchObject({
      contactId,
      connectionId,
      unread: 0,
      awaitingSince: null,
      status: "resolvida",
      lastMessageAt: new Date("2026-12-27T17:08:00.000Z"),
      lastMessagePreview: "ok",
    });
    expect(
      s.messages.map((m) => [m.direction, m.author, m.text, m.sentAt.toISOString(), m.status]),
    ).toEqual([
      [
        "in",
        "contact",
        "Oi, tudo bem?\nQueria saber o preço do botox",
        "2026-12-27T17:05:00.000Z",
        null,
      ],
      [
        "out",
        "team_phone",
        "(mídia não incluída na exportação)",
        "2026-12-27T17:06:00.000Z",
        "enviada",
      ],
      ["out", "team_phone", "Posso te ligar?", "2026-12-27T17:07:00.000Z", "enviada"],
      ["in", "contact", "ok", "2026-12-27T17:08:00.000Z", null],
      ["in", "contact", "ok", "2026-12-27T17:08:00.000Z", null],
    ]);
    expect(s.messages.every((m) => m.waMessageId?.startsWith("importado:"))).toBe(true);
    expect(s.deals).toHaveLength(0);
    expect(published).toEqual([]);
  });

  it("importar o mesmo arquivo duas vezes deixa o banco igual", async () => {
    await post("", txtBody());
    const first = await snapshot();
    const again = await post("", txtBody());
    expect(again.json().totals).toEqual({ novas: 0, repetidas: 5, sistema: 2, recusadas: 1 });
    expect(await snapshot()).toEqual(first);
  });

  it("não duplica mensagem que já chegou pelo WhatsApp e não mexe nos contadores da conversa", async () => {
    const [conv] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .insert(schema.conversations)
        .values({
          organizationId: orgId,
          contactId,
          connectionId,
          unread: 2,
          awaitingSince: new Date("2026-12-28T12:00:00Z"),
          lastMessageAt: new Date("2026-12-28T12:00:00Z"),
          lastMessagePreview: "mensagem mais nova",
        })
        .returning(),
    );
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.insert(schema.messages).values({
        organizationId: orgId,
        conversationId: conv?.id ?? "",
        connectionId,
        waMessageId: "WA-REAL-1",
        direction: "out",
        author: "team_phone",
        type: "text",
        text: "Posso te ligar?",
        status: "lida",
        sentAt: new Date("2026-12-27T17:07:41.000Z"),
      }),
    );
    const res = await post("", txtBody());
    expect(res.json().totals).toEqual({ novas: 4, repetidas: 1, sistema: 2, recusadas: 1 });
    const s = await snapshot();
    expect(s.messages.filter((m) => m.text === "Posso te ligar?")).toHaveLength(1);
    expect(s.conversations).toHaveLength(1);
    expect(s.conversations[0]).toMatchObject({
      unread: 2,
      awaitingSince: new Date("2026-12-28T12:00:00Z"),
      status: "aberta",
      lastMessagePreview: "mensagem mais nova",
    });
  });

  it("o nome da clínica precisa estar no arquivo, e a conversa precisa ser de duas pessoas", async () => {
    const wrong = await post("/preview", txtBody({ clinicAuthor: "Outro Nome" }));
    expect(wrong.statusCode).toBe(422);
    const group = await post(
      "/preview",
      txtBody({
        content: `${TXT}\n27/12/2026 14:10 - Terceira Pessoa: oi`,
      }),
    );
    expect(group.statusCode).toBe(422);
  });
});

describe("histórico em CSV (telefone, data, autor, texto)", () => {
  // Como a tabela "mensagens" da Ana: telefone só com dígitos, às vezes sem o nono dígito.
  const CSV = [
    "telefone,data,autor,texto",
    "555190000001,2026-12-20 14:05:32.123-03,lead,Oi",
    "5551990000001,2026-12-20 14:05:50-03,ana,Olá! Sou a Ana da clínica.",
    "5551990000002,2026-12-21 09:00:00-03,lead,Bom dia",
    ",2026-12-21 09:00:00-03,lead,sem telefone",
    "5551990000003,ontem,lead,data ruim",
    "5551990000003,2026-12-21 09:00:00-03,lead,",
  ].join("\n");
  const csvBody = { format: "csv", content: CSV, connectionId, contactAuthors: ["lead"] };

  it("usa o contato que já existe (com ou sem o nono dígito) e cria o que falta", async () => {
    const preview = await post("/preview", { ...csvBody, connectionId });
    expect(preview.json()).toEqual({
      totals: { novas: 3, repetidas: 0, sistema: 0, recusadas: 3 },
      conversations: { novas: 2, existentes: 0 },
      contactsToCreate: 1,
      refused: [
        { line: 5, reason: "Sem telefone" },
        { line: 6, reason: "Data inválida" },
        { line: 7, reason: "Sem texto" },
      ],
    });
    const res = await post("", { ...csvBody, connectionId });
    expect(res.statusCode).toBe(200);
    const s = await snapshot();
    expect(s.contacts.map((c) => [c.name, c.phone, c.optIn])).toEqual([
      ["Maria Teste", "+5551990000001", null],
      ["+5551990000002", "+5551990000002", null],
    ]);
    const maria = s.messages.filter((m) => m.text !== "Bom dia");
    expect(maria.map((m) => [m.direction, m.author, m.sentAt.toISOString()])).toEqual([
      ["in", "contact", "2026-12-20T17:05:32.123Z"],
      ["out", "team_phone", "2026-12-20T17:05:50.000Z"],
    ]);
    expect(s.deals).toHaveLength(0);
    expect(s.conversations.every((c) => c.unread === 0 && c.awaitingSince === null)).toBe(true);
  });

  it("autor que é o nome de um agente fica como mensagem do agente", async () => {
    const [agent] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.insert(schema.agents).values({ organizationId: orgId, name: "Ana" }).returning(),
    );
    await post("", { ...csvBody, connectionId });
    const s = await snapshot();
    const ana = s.messages.find((m) => m.direction === "out");
    expect(ana?.author).toBe(`agent:${agent?.id}`);
  });

  it("importar o mesmo CSV duas vezes deixa o banco igual", async () => {
    await post("", { ...csvBody, connectionId });
    const first = await snapshot();
    const again = await post("", { ...csvBody, connectionId });
    expect(again.json().totals).toEqual({ novas: 0, repetidas: 3, sistema: 0, recusadas: 3 });
    expect(await snapshot()).toEqual(first);
  });

  it("sem as colunas telefone, data, autor e texto: 422", async () => {
    const res = await post("/preview", {
      ...csvBody,
      connectionId,
      content: "fone,quando\n5551990000001,2026-12-20",
    });
    expect(res.statusCode).toBe(422);
  });
});

describe("histórico: quem pode", () => {
  it("usuário que não é admin recebe 403", async () => {
    const user = await memberSession(ctx, orgId, "usuario@exemplo.com", "usuario");
    for (const path of ["/preview", ""]) {
      expect((await post(path, txtBody(), user.cookie)).statusCode).toBe(403);
    }
  });

  it("contato ou número de outra organização: 404 e nada gravado", async () => {
    const other = (await seedOrganization(ctx.db)).id;
    const [foreign] = await schema.withOrg(ctx.db, other, (tx) =>
      tx
        .insert(schema.contacts)
        .values({ organizationId: other, name: "Da Outra", phone: "+5551990000009" })
        .returning(),
    );
    const res = await post("", txtBody({ contactId: foreign?.id }));
    expect(res.statusCode).toBe(404);
    const [foreignConn] = await schema.withOrg(ctx.db, other, (tx) =>
      tx
        .insert(schema.whatsappConnections)
        .values({ organizationId: other, instanceName: "outra-instancia", status: "connected" })
        .returning(),
    );
    const res2 = await post("", txtBody({ connectionId: foreignConn?.id }));
    expect(res2.statusCode).toBe(404);
    expect((await snapshot()).messages).toHaveLength(0);
    const theirs = await schema.withOrg(ctx.db, other, (tx) =>
      tx.select().from(schema.messages).where(eq(schema.messages.organizationId, other)),
    );
    expect(theirs).toHaveLength(0);
  });

  it("nenhuma mensagem ou nome do arquivo vai para o log", async () => {
    const logs: string[] = [];
    const logged = await buildApp(
      { db: ctx.db, config: testConfig, sendMail: async () => {}, evolution: null, uazapi: null },
      { logger: { level: "trace", stream: { write: (line: string) => logs.push(line) } } },
    );
    try {
      await post("/preview", txtBody(), admin.cookie, logged);
      expect((await post("", txtBody(), admin.cookie, logged)).statusCode).toBe(200);
      await post("", txtBody({ clinicAuthor: "Outro Nome" }), admin.cookie, logged);
      const text = logs.join("\n");
      expect(text.length).toBeGreaterThan(0);
      for (const secret of ["Maria Teste", "preço do botox", "Posso te ligar", "Recepção Teste"]) {
        expect(text).not.toContain(secret);
      }
    } finally {
      await logged.close();
    }
  });
});
