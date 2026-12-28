import { createHash } from "node:crypto";
import * as schema from "@nexo/db";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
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

// Dados fictícios: a mesma conversa exportada que os testes do histórico usam, sem a linha ruim.
const TXT = [
  "27/12/2026 14:05 - Maria Teste: Oi, tudo bem?",
  "Queria saber o preço do botox",
  "27/12/2026 14:06 - Recepção Teste: <Mídia oculta>",
  "27/12/2026 14:07 - Recepção Teste: Posso te ligar?",
  "27/12/2026 14:08 - Maria Teste: ok",
  "27/12/2026 14:08 - Maria Teste: ok",
].join("\n");

const txtBody = (extra: Record<string, unknown> = {}) => ({
  format: "whatsapp",
  content: TXT,
  contactId,
  connectionId,
  clinicAuthor: "Recepção Teste",
  ...extra,
});

const HISTORY_CSV = [
  "telefone,data,autor,texto",
  "5551990000001,2026-12-20 14:05:32-03,lead,Oi",
  "5551990000002,2026-12-21 09:00:00-03,lead,Bom dia",
].join("\n");

const MAPPING = { name: "nome", phone: "telefone", email: "email", tags: "tags", notes: "obs" };

beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp();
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

const send = (
  method: "GET" | "POST" | "PATCH",
  url: string,
  payload?: unknown,
  cookie = admin.cookie,
  app = ctx.app,
) =>
  app.inject({
    method,
    url,
    headers: { cookie },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });

const importHistory = async (body: unknown) => {
  const res = await send("POST", "/api/org/imports/history", body);
  expect(res.statusCode).toBe(200);
  return res.json() as { batchId: string | null };
};
const SHORT = { name: "nome", phone: "telefone" };
const importContacts = async (content: string, mapping: Record<string, string> = MAPPING) => {
  const res = await send("POST", "/api/org/imports/contacts", { content, mapping });
  expect(res.statusCode).toBe(200);
  return res.json() as { batchId: string | null };
};
const undoPreview = (id: string, cookie = admin.cookie) =>
  send("POST", `/api/org/imports/${id}/undo/preview`, {}, cookie);
const undo = (id: string, cookie = admin.cookie) =>
  send("POST", `/api/org/imports/${id}/undo`, {}, cookie);

const snapshot = () =>
  schema.withOrg(ctx.db, orgId, async (tx) => ({
    contacts: await tx.select().from(schema.contacts).orderBy(asc(schema.contacts.phone)),
    conversations: await tx.select().from(schema.conversations),
    messages: await tx.select().from(schema.messages).orderBy(asc(schema.messages.sentAt)),
  }));

const summary = (
  remove: Partial<Record<"mensagens" | "conversas" | "contatos" | "revertidos", number>>,
  keep: Partial<Record<"conversas" | "contatos" | "revertidos", number>> = {},
) => ({
  remove: { mensagens: 0, conversas: 0, contatos: 0, revertidos: 0, ...remove },
  keep: { conversas: 0, contatos: 0, revertidos: 0, ...keep },
});

describe("desfazer histórico", () => {
  it("apaga só as mensagens daquela importação e a conversa que ela criou", async () => {
    const { batchId } = await importHistory(txtBody());
    expect(batchId).toEqual(expect.any(String));
    const id = batchId ?? "";

    const preview = await undoPreview(id);
    expect(preview.statusCode).toBe(200);
    expect(preview.json()).toEqual(summary({ mensagens: 5, conversas: 1 }));
    expect((await snapshot()).messages).toHaveLength(5);

    const res = await undo(id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(summary({ mensagens: 5, conversas: 1 }));
    const s = await snapshot();
    expect(s.messages).toHaveLength(0);
    expect(s.conversations).toHaveLength(0);
    expect(s.contacts.map((c) => c.name)).toEqual(["Maria Teste"]);
  });

  it("conversa que já existia fica, e volta a mostrar a última mensagem de antes", async () => {
    const before = new Date("2026-12-26T12:00:00.000Z");
    const [conv] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .insert(schema.conversations)
        .values({
          organizationId: orgId,
          contactId,
          connectionId,
          status: "resolvida",
          lastMessageAt: before,
          lastMessagePreview: "mensagem de antes",
        })
        .returning(),
    );
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.insert(schema.messages).values({
        organizationId: orgId,
        conversationId: conv?.id ?? "",
        connectionId,
        waMessageId: "WA-REAL-1",
        direction: "in",
        author: "contact",
        type: "text",
        text: "mensagem de antes",
        sentAt: before,
      }),
    );
    const { batchId } = await importHistory(txtBody());
    expect((await snapshot()).conversations[0]?.lastMessagePreview).toBe("ok");

    const res = await undo(batchId ?? "");
    expect(res.json()).toEqual(summary({ mensagens: 5 }));
    const s = await snapshot();
    expect(s.messages.map((m) => m.waMessageId)).toEqual(["WA-REAL-1"]);
    expect(s.conversations).toHaveLength(1);
    expect(s.conversations[0]).toMatchObject({
      id: conv?.id,
      lastMessageAt: before,
      lastMessagePreview: "mensagem de antes",
    });
  });

  it("conversa que recebeu mensagem depois da importação não é apagada", async () => {
    const { batchId } = await importHistory(txtBody());
    const [conv] = (await snapshot()).conversations;
    const later = new Date("2026-12-29T10:00:00.000Z");
    await schema.withOrg(ctx.db, orgId, async (tx) => {
      await tx.insert(schema.messages).values({
        organizationId: orgId,
        conversationId: conv?.id ?? "",
        connectionId,
        waMessageId: "WA-NOVA-1",
        direction: "in",
        author: "contact",
        type: "text",
        text: "voltei a escrever",
        sentAt: later,
      });
      await tx
        .update(schema.conversations)
        .set({ lastMessageAt: later, lastMessagePreview: "voltei a escrever", status: "aberta" })
        .where(eq(schema.conversations.id, conv?.id ?? ""));
    });

    const res = await undo(batchId ?? "");
    expect(res.json()).toEqual(summary({ mensagens: 5 }, { conversas: 1 }));
    const s = await snapshot();
    expect(s.messages.map((m) => m.waMessageId)).toEqual(["WA-NOVA-1"]);
    expect(s.conversations[0]).toMatchObject({
      lastMessageAt: later,
      lastMessagePreview: "voltei a escrever",
    });
  });

  it("contato que o CSV de histórico criou sai junto, a menos que alguém o tenha editado", async () => {
    const csv = { format: "csv", content: HISTORY_CSV, connectionId, contactAuthors: ["lead"] };
    const first = await importHistory(csv);
    expect((await undo(first.batchId ?? "")).json()).toEqual(
      summary({ mensagens: 2, conversas: 2, contatos: 1 }),
    );
    let s = await snapshot();
    expect(s.contacts.map((c) => c.phone)).toEqual(["+5551990000001"]);
    expect(s.conversations).toHaveLength(0);

    const second = await importHistory(csv);
    const created = (await snapshot()).contacts.find((c) => c.phone === "+5551990000002");
    const edit = await send("PATCH", `/api/org/contacts/${created?.id}`, { name: "Joana Teste" });
    expect(edit.statusCode).toBe(200);
    expect((await undo(second.batchId ?? "")).json()).toEqual(
      summary({ mensagens: 2, conversas: 2 }, { contatos: 1 }),
    );
    s = await snapshot();
    expect(s.contacts.map((c) => c.name)).toEqual(["Maria Teste", "Joana Teste"]);
    expect(s.messages).toHaveLength(0);
  });

  it("reimportar depois de desfazer grava de novo, e importação sem nada novo não abre lote", async () => {
    const { batchId } = await importHistory(txtBody());
    expect((await importHistory(txtBody())).batchId).toBeNull();
    await undo(batchId ?? "");
    const again = await send("POST", "/api/org/imports/history", txtBody());
    expect(again.json().totals.novas).toBe(5);
    expect((await snapshot()).messages).toHaveLength(5);
  });

  it("mensagem que chega enquanto o desfazer roda fica, com a conversa", async () => {
    const { batchId } = await importHistory(txtBody());
    const [conv] = (await snapshot()).conversations;
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let inserted = () => {};
    const ready = new Promise<void>((resolve) => {
      inserted = resolve;
    });
    // O worker grava uma mensagem real e ainda não terminou quando o desfazer começa.
    const worker = schema.withOrg(ctx.db, orgId, async (tx) => {
      await tx.insert(schema.messages).values({
        organizationId: orgId,
        conversationId: conv?.id ?? "",
        connectionId,
        waMessageId: "WA-CORRIDA-1",
        direction: "in",
        author: "contact",
        type: "text",
        text: "chegou agora",
        sentAt: new Date("2026-12-29T10:00:00.000Z"),
      });
      inserted();
      await gate;
    });
    await ready;
    const pending = undo(batchId ?? "");
    await new Promise((resolve) => setTimeout(resolve, 300));
    release();
    await worker;

    const res = await pending;
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(summary({ mensagens: 5 }, { conversas: 1 }));
    const s = await snapshot();
    expect(s.messages.map((m) => m.waMessageId)).toEqual(["WA-CORRIDA-1"]);
    expect(s.conversations.map((c) => c.id)).toEqual([conv?.id]);
  });

  it("conversa ligada a um card fica, e o card continua ligado a ela", async () => {
    const first = await importHistory(txtBody());
    const [conv] = (await snapshot()).conversations;
    await schema.withOrg(ctx.db, orgId, async (tx) => {
      const p = await schema.createPipeline(tx, orgId, { name: "Vendas" });
      await tx.insert(schema.deals).values({
        organizationId: orgId,
        pipelineId: p.id,
        stageId: (await schema.initialStage(tx, p.id))?.id ?? "",
        contactId,
        conversationId: conv?.id ?? "",
        title: "Maria Teste",
      });
    });
    expect((await undo(first.batchId ?? "")).json()).toEqual(
      summary({ mensagens: 5 }, { conversas: 1 }),
    );
    const [deal] = await schema.withOrg(ctx.db, orgId, (tx) => tx.select().from(schema.deals));
    expect(deal?.conversationId).toBe(conv?.id);
  });

  it("conversa com responsável fica", async () => {
    const { batchId } = await importHistory(txtBody());
    const [conv] = (await snapshot()).conversations;
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .update(schema.conversations)
        .set({ assignedTo: admin.userId })
        .where(eq(schema.conversations.id, conv?.id ?? "")),
    );
    expect((await undo(batchId ?? "")).json()).toEqual(summary({ mensagens: 5 }, { conversas: 1 }));
    expect((await snapshot()).conversations.map((c) => c.id)).toEqual([conv?.id]);
  });
});

describe("desfazer contatos", () => {
  async function seed(name: string, phone: string, extra: Record<string, unknown> = {}) {
    const [row] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .insert(schema.contacts)
        .values({ organizationId: orgId, name, phone, ...extra })
        .returning(),
    );
    return row?.id ?? "";
  }

  it("apaga os criados e devolve o que preencheu, sem tocar no que mudou depois", async () => {
    const a = await seed("Carla Teste", "+5551990000002", { tags: ["antiga"] });
    const b = await seed("Bruno Teste", "+5551990000003");
    const { batchId } = await importContacts(
      [
        "nome;telefone;email;tags;obs",
        "Carla;51990000002;carla@exemplo.com;vip, antiga;",
        "Bruno;51990000003;;;prefere manhã",
        "Nova Pessoa;51990000004;nova@exemplo.com;;",
        "Outra Pessoa;51990000005;;;",
      ].join("\n"),
    );
    const outra = (await snapshot()).contacts.find((c) => c.phone === "+5551990000005");
    await send("PATCH", `/api/org/contacts/${b}`, { notes: "prefere tarde" });
    await send("PATCH", `/api/org/contacts/${outra?.id}`, { name: "Outra Pessoa Editada" });

    const expected = summary({ contatos: 1, revertidos: 1 }, { contatos: 1, revertidos: 1 });
    expect((await undoPreview(batchId ?? "")).json()).toEqual(expected);
    expect((await undo(batchId ?? "")).json()).toEqual(expected);

    const s = await snapshot();
    expect(s.contacts.map((c) => c.phone)).toEqual([
      "+5551990000001",
      "+5551990000002",
      "+5551990000003",
      "+5551990000005",
    ]);
    const byId = new Map(s.contacts.map((c) => [c.id, c]));
    expect(byId.get(a)).toMatchObject({ email: null, tags: ["antiga"] });
    expect(byId.get(b)).toMatchObject({ notes: "prefere tarde" });
    expect(s.contacts.find((c) => c.phone === "+5551990000005")?.name).toBe("Outra Pessoa Editada");
  });

  it("contato criado que outra importação completou depois fica", async () => {
    const { batchId } = await importContacts("nome;telefone\nNova Pessoa;51990000004", SHORT);
    await importContacts("nome;telefone;email\nNova Pessoa;51990000004;nova@exemplo.com", {
      ...SHORT,
      email: "email",
    });
    expect((await undo(batchId ?? "")).json()).toEqual(summary({}, { contatos: 1 }));
    const nova = (await snapshot()).contacts.find((c) => c.phone === "+5551990000004");
    expect(nova?.email).toBe("nova@exemplo.com");
  });

  it("contato criado que já tem conversa fica", async () => {
    const { batchId } = await importContacts("nome;telefone\nNova Pessoa;51990000004", SHORT);
    const nova = (await snapshot()).contacts.find((c) => c.phone === "+5551990000004");
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .insert(schema.conversations)
        .values({ organizationId: orgId, contactId: nova?.id ?? "", connectionId }),
    );
    expect((await undo(batchId ?? "")).json()).toEqual(summary({}, { contatos: 1 }));
    expect((await snapshot()).contacts.map((c) => c.phone)).toContain("+5551990000004");
  });

  it("contato com um campo mudado depois conta só como mantido, e o resto volta", async () => {
    const a = await seed("Carla Teste", "+5551990000002", { tags: ["antiga"] });
    const { batchId } = await importContacts(
      "nome;telefone;email;tags\nCarla;51990000002;carla@exemplo.com;vip",
      { ...SHORT, email: "email", tags: "tags" },
    );
    await send("PATCH", `/api/org/contacts/${a}`, { email: "carla.nova@exemplo.com" });
    expect((await undo(batchId ?? "")).json()).toEqual(summary({}, { revertidos: 1 }));
    const carla = (await snapshot()).contacts.find((c) => c.id === a);
    expect(carla).toMatchObject({ email: "carla.nova@exemplo.com", tags: ["antiga"] });
  });

  it("desfaz mais de mil contatos de uma vez", async () => {
    const rows = ["nome;telefone"];
    for (let i = 0; i < 1001; i++) rows.push(`Pessoa ${i};5551980${String(i).padStart(6, "0")}`);
    const { batchId } = await importContacts(rows.join("\n"), SHORT);
    expect((await snapshot()).contacts).toHaveLength(1002);
    expect((await undo(batchId ?? "")).json()).toEqual(summary({ contatos: 1001 }));
    expect((await snapshot()).contacts.map((c) => c.name)).toEqual(["Maria Teste"]);
  });
});

describe("desfazer: lista, prazo e quem pode", () => {
  it("a lista mostra o tipo, quem importou, os totais e até quando dá para desfazer", async () => {
    await importContacts("nome;telefone\nNova Pessoa;51990000004", SHORT);
    await importHistory(txtBody());
    const res = await send("GET", "/api/org/imports");
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const items = res.json().items as Record<string, unknown>[];
    expect(items.map((i) => [i.kind, i.format, i.createdByName, i.status, i.canUndo])).toEqual([
      ["historico", "whatsapp", "Pessoa Teste", "ativa", true],
      ["contatos", "csv", "Pessoa Teste", "ativa", true],
    ]);
    expect(items[0]?.totals).toEqual({ novas: 5, repetidas: 0, sistema: 0, recusadas: 0 });
    const createdAt = new Date(String(items[0]?.createdAt)).getTime();
    expect(new Date(String(items[0]?.undoUntil)).getTime() - createdAt).toBe(7 * 24 * 3600_000);
  });

  it("não desfaz duas vezes nem depois de 7 dias", async () => {
    const first = (await importHistory(txtBody())).batchId ?? "";
    expect((await undo(first)).statusCode).toBe(200);
    const twice = await undo(first);
    expect(twice.statusCode).toBe(409);
    expect(twice.json().error).toBe("import_undone");
    const listed = (await send("GET", "/api/org/imports")).json().items[0];
    expect(listed).toMatchObject({ status: "desfeita", canUndo: false });
    expect(listed.undoneAt).toEqual(expect.any(String));

    const old =
      (await importContacts("nome;telefone\nNova Pessoa;51990000004", SHORT)).batchId ?? "";
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .update(schema.importBatches)
        .set({ createdAt: new Date(Date.now() - 8 * 24 * 3600_000) })
        .where(eq(schema.importBatches.id, old)),
    );
    for (const res of [await undoPreview(old), await undo(old)]) {
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toBe("import_expired");
    }
    expect((await snapshot()).contacts.map((c) => c.phone)).toContain("+5551990000004");
  });

  it("usuário que não é admin recebe 403; lote de outra organização dá 404 e nada muda", async () => {
    const { batchId } = await importHistory(txtBody());
    const user = await memberSession(ctx, orgId, "usuario@exemplo.com", "usuario");
    expect((await send("GET", "/api/org/imports", undefined, user.cookie)).statusCode).toBe(403);
    expect((await undoPreview(batchId ?? "", user.cookie)).statusCode).toBe(403);
    expect((await undo(batchId ?? "", user.cookie)).statusCode).toBe(403);

    const other = (await seedOrganization(ctx.db)).id;
    const outsider = await memberSession(ctx, other, "outra@exemplo.com", "admin");
    expect((await undoPreview(batchId ?? "", outsider.cookie)).statusCode).toBe(404);
    expect((await undo(batchId ?? "", outsider.cookie)).statusCode).toBe(404);
    expect(
      (await send("GET", "/api/org/imports", undefined, outsider.cookie)).json().items,
    ).toEqual([]);
    expect((await snapshot()).messages).toHaveLength(5);
    expect((await undoPreview("nao-e-um-id")).statusCode).toBe(404);
  });

  it("o registro da importação e o log não guardam nome, telefone, e-mail, tag nem mensagem", async () => {
    const logs: string[] = [];
    const logged = await buildApp(
      { db: ctx.db, config: testConfig, sendMail: async () => {}, evolution: null, uazapi: null },
      { logger: { level: "trace", stream: { write: (line: string) => logs.push(line) } } },
    );
    try {
      const c = await send(
        "POST",
        "/api/org/imports/contacts",
        {
          content: "nome;telefone;email;tags\nNova Pessoa;51990000004;nova@exemplo.com;tagsecreta",
          mapping: { ...SHORT, email: "email", tags: "tags" },
        },
        admin.cookie,
        logged,
      );
      const h = await send("POST", "/api/org/imports/history", txtBody(), admin.cookie, logged);
      for (const id of [c.json().batchId, h.json().batchId]) {
        expect(
          (await send("POST", `/api/org/imports/${id}/undo/preview`, {}, admin.cookie, logged))
            .statusCode,
        ).toBe(200);
        expect(
          (await send("POST", `/api/org/imports/${id}/undo`, {}, admin.cookie, logged)).statusCode,
        ).toBe(200);
      }
      await send("GET", "/api/org/imports", undefined, admin.cookie, logged);
      const rows = await schema.withOrg(ctx.db, orgId, (tx) =>
        tx.select().from(schema.importBatches),
      );
      expect(rows).toHaveLength(2);
      const stored = JSON.stringify(rows);
      const text = logs.join("\n");
      for (const secret of [
        "Nova Pessoa",
        "51990000004",
        "nova@exemplo.com",
        "tagsecreta",
        "Maria Teste",
        "Posso te ligar",
        "Recepção Teste",
      ]) {
        expect(stored).not.toContain(secret);
        expect(text).not.toContain(secret);
      }
    } finally {
      await logged.close();
    }
  });

  it("o lote não guarda hash que se refaça só com o que está no banco, e esquece tudo ao desfazer", async () => {
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.insert(schema.contacts).values({
        organizationId: orgId,
        name: "Carla Teste",
        phone: "+5551990000002",
      }),
    );
    const { batchId } = await importContacts(
      "nome;telefone;email;tags\nCarla;51990000002;carla@exemplo.com;vip",
      { ...SHORT, email: "email", tags: "tags" },
    );
    const read = async () =>
      (
        await schema.withOrg(ctx.db, orgId, (tx) =>
          tx
            .select()
            .from(schema.importBatches)
            .where(eq(schema.importBatches.id, batchId ?? "")),
        )
      )[0];
    const stored = JSON.stringify((await read())?.undo);
    // Quem lê o banco tem o id do lote: sem uma chave do servidor, não dá para testar palpites.
    const guess = (...parts: string[]) =>
      createHash("sha256")
        .update([batchId, ...parts].join("\u0000"))
        .digest("hex");
    expect(stored).toContain('"patched"');
    expect(stored).not.toContain(guess("campo", "email", "carla@exemplo.com"));
    expect(stored).not.toContain(guess("tag", "vip"));

    expect((await undo(batchId ?? "")).statusCode).toBe(200);
    expect((await read())?.undo).toEqual({ contacts: [], patched: [], conversations: [] });
  });
});
