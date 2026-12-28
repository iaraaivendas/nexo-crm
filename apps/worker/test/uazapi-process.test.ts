import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import type { MediaJob } from "@nexo/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  mapUazapiConnectionStatus,
  mapUazapiState,
  processUazapiEvent,
  UAZAPI_HANDLERS,
} from "../src/uazapi/handlers.ts";
import {
  fakePublisher,
  reloadConnection,
  reloadEvent,
  seedUazapiConnection,
  seedUazapiEvent,
  testDb,
  uazapiFixture,
} from "./helpers.ts";

const db: Db = testDb();
afterAll(() => db.$client.end());

let orgId: string;
let connId: string;
let pub: ReturnType<typeof fakePublisher>;
let jobs: MediaJob[];

beforeEach(async () => {
  const seeded = await seedUazapiConnection(db, "connected");
  orgId = seeded.orgId;
  connId = seeded.conn.id;
  pub = fakePublisher();
  jobs = [];
});

async function run(name: string, override?: Record<string, unknown>) {
  const ev = await seedUazapiEvent(db, orgId, connId, { ...uazapiFixture(name), ...override });
  await processUazapiEvent(
    { db, publish: pub.publish, enqueueMedia: async (job) => void jobs.push(job) },
    ev.id,
  );
  return ev;
}

/** Troca campos de `message` numa cópia da fixture. */
const withMessage = (name: string, over: Record<string, unknown>) => {
  const p = uazapiFixture(name);
  return { message: { ...(p.message as object), ...over } };
};

const all = <T>(fn: (tx: schema.Tx) => Promise<T>) => schema.withSuperadmin(db, fn);
const messages = () => all((tx) => tx.select().from(schema.messages));

describe("mensagens recebidas da Uazapi", () => {
  it("texto recebido cria contato, conversa, mensagem e card automático", async () => {
    const pipeline = await all((tx) => schema.seedPipelineRa15(tx, orgId));
    const ev = await run("texto");

    expect((await reloadEvent(db, ev.id))?.error).toBeNull();
    const contacts = await all((tx) => tx.select().from(schema.contacts));
    expect(contacts).toHaveLength(1);
    expect(contacts[0]).toMatchObject({
      organizationId: orgId,
      phone: "+5511888888888",
      name: "Cliente Teste",
      waJid: "5511888888888@s.whatsapp.net",
      origin: "whatsapp",
    });

    const conversations = await all((tx) => tx.select().from(schema.conversations));
    expect(conversations).toHaveLength(1);
    expect(conversations[0]).toMatchObject({
      contactId: contacts[0]?.id,
      connectionId: connId,
      status: "aberta",
      unread: 1,
      lastMessagePreview: "oi",
    });

    const list = await messages();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      conversationId: conversations[0]?.id,
      connectionId: connId,
      waMessageId: "3EB0TEXTO0001",
      direction: "in",
      author: "contact",
      type: "text",
      text: "oi",
      status: null,
    });
    expect(list[0]?.sentAt?.toISOString()).toBe(new Date(1765800000000).toISOString());
    // O que fica em `raw` é o aviso como a API o gravou: sem o token da instância.
    expect(JSON.stringify(list[0]?.raw)).not.toContain("T1");

    const deals = await all((tx) => tx.select().from(schema.deals));
    expect(deals).toHaveLength(1);
    expect(deals[0]).toMatchObject({
      pipelineId: pipeline.id,
      conversationId: conversations[0]?.id,
      title: "Cliente Teste",
      origin: "auto",
    });
    expect(pub.published.map((p) => p.event.type)).toEqual(["message.created", "deal.moved"]);
  });

  it("o mesmo aviso duas vezes não duplica a mensagem", async () => {
    await run("texto");
    pub.published.length = 0;
    const again = await run("texto");

    expect(await messages()).toHaveLength(1);
    expect(await all((tx) => tx.select().from(schema.conversations))).toHaveLength(1);
    expect((await reloadEvent(db, again.id))?.processedAt).toBeInstanceOf(Date);
    expect(pub.published).toEqual([]);
  });

  it("eco da API anexa ao envio pendente do CRM em vez de criar outra", async () => {
    await run("texto");
    const [inbound] = await messages();
    if (!inbound) throw new Error("sem mensagem recebida");
    const [pending] = await schema.withOrg(db, orgId, (tx) =>
      tx
        .insert(schema.messages)
        .values({
          organizationId: orgId,
          conversationId: inbound.conversationId,
          connectionId: connId,
          direction: "out",
          author: "user:u1",
          type: "text",
          text: "Mensagem enviada pelo CRM",
          status: "enviando",
          sentAt: new Date(),
        })
        .returning(),
    );
    if (!pending) throw new Error("sem mensagem do CRM");
    pub.published.length = 0;

    await run("enviada-pela-api");

    const list = await messages();
    expect(list).toHaveLength(2);
    expect(list.find((m) => m.id === pending.id)).toMatchObject({
      waMessageId: "3EB0API000001",
      author: "user:u1",
      status: "enviada",
    });
    expect(pub.published.map((p) => p.event)).toEqual([
      {
        type: "message.updated",
        conversationId: pending.conversationId,
        messageId: pending.id,
        status: "enviada",
      },
    ]);
  });

  it("contato que já existe pela Evolution é reaproveitado", async () => {
    await schema.withOrg(db, orgId, (tx) =>
      tx.insert(schema.contacts).values({
        organizationId: orgId,
        name: "Cliente da Evolution",
        phone: "+5511888888888",
        waJid: "5511888888888@s.whatsapp.net",
        origin: "whatsapp",
      }),
    );

    await run("texto");

    const contacts = await all((tx) => tx.select().from(schema.contacts));
    expect(contacts).toHaveLength(1);
    expect(contacts[0]).toMatchObject({ name: "Cliente da Evolution", phone: "+5511888888888" });
    const [message] = await messages();
    const [conversation] = await all((tx) => tx.select().from(schema.conversations));
    expect(conversation?.contactId).toBe(contacts[0]?.id);
    expect(message?.conversationId).toBe(conversation?.id);
  });

  it("imagem recebida enfileira o download", async () => {
    await run("imagem");

    const [message] = await messages();
    expect(message).toMatchObject({
      type: "image",
      text: "Foto do antes",
      mediaMime: "image/jpeg",
      mediaStatus: "pendente",
    });
    expect(jobs).toEqual([{ organizationId: orgId, messageId: message?.id }]);
  });

  it("mensagem enviada pelo celular da empresa fica como team_phone e não cria card", async () => {
    await schema.withSuperadmin(db, (tx) => schema.seedPipelineRa15(tx, orgId));
    await run("enviada-pelo-celular");

    const [message] = await messages();
    expect(message).toMatchObject({
      waMessageId: "3EB0CELULAR01",
      direction: "out",
      author: "team_phone",
      status: "enviada",
    });
    expect(await all((tx) => tx.select().from(schema.deals))).toHaveLength(0);
  });

  it("grupo é marcado como processado sem criar nada", async () => {
    const ev = await run("grupo");

    const e = await reloadEvent(db, ev.id);
    expect(e?.processedAt).toBeInstanceOf(Date);
    expect(e?.error).toBeNull();
    expect(await all((tx) => tx.select().from(schema.contacts))).toHaveLength(0);
    expect(await all((tx) => tx.select().from(schema.conversations))).toHaveLength(0);
    expect(await messages()).toHaveLength(0);
    expect(pub.published).toEqual([]);
  });

  it("reação, canal e edição também são marcados como processados sem criar nada", async () => {
    for (const payload of [
      uazapiFixture("reacao"),
      uazapiFixture("canal"),
      { ...uazapiFixture("texto"), ...withMessage("texto", { edited: "3EB0TEXTO0000" }) },
    ]) {
      const ev = await seedUazapiEvent(db, orgId, connId, payload);
      await processUazapiEvent({ db, publish: pub.publish }, ev.id);
      expect((await reloadEvent(db, ev.id))?.processedAt).toBeInstanceOf(Date);
    }
    expect(await messages()).toHaveLength(0);
    expect(await all((tx) => tx.select().from(schema.contacts))).toHaveLength(0);
  });

  it("o aviso da Uazapi nunca cai nos tratadores da Evolution", async () => {
    // "messages.upsert" é o nome do aviso da Evolution: aqui ninguém trata.
    const ev = await run("texto", { EventType: "messages.upsert" });
    expect((await reloadEvent(db, ev.id))?.processedAt).toBeInstanceOf(Date);
    expect(await messages()).toHaveLength(0);
    expect(Object.keys(UAZAPI_HANDLERS).sort()).toEqual([
      "connection",
      "messages",
      "messages.update",
    ]);
  });
});

describe("estado de entrega (messages_update)", () => {
  /** Mensagem enviada pelo celular da empresa (id 3EB0CELULAR01), estado "enviada". */
  const sentFromPhone = () => run("enviada-pelo-celular");
  const update = (over: Record<string, unknown>) => run("lida", over);
  const status = async () => (await messages())[0]?.status;

  it("ReadReceipt marca lida e não volta para entregue", async () => {
    await sentFromPhone();
    const [msg] = await messages();
    pub.published.length = 0;

    const ev = await update({});
    expect((await reloadEvent(db, ev.id))?.error).toBeNull();
    expect(await status()).toBe("lida");
    expect(pub.published.map((p) => p.event)).toEqual([
      {
        type: "message.updated",
        conversationId: msg?.conversationId,
        messageId: msg?.id,
        status: "lida",
      },
    ]);

    pub.published.length = 0;
    await update({
      state: "Delivered",
      event: { ...(uazapiFixture("lida").event as object), Type: "Delivered" },
    });
    expect(await status()).toBe("lida");
    expect(pub.published).toEqual([]);
  });

  it("sem state, o Type do evento decide", async () => {
    await sentFromPhone();
    await update({
      state: undefined,
      event: { ...(uazapiFixture("lida").event as object), Type: "Played" },
    });
    expect(await status()).toBe("lida");
  });

  it("Delivered marca entregue", async () => {
    await sentFromPhone();
    await update({ state: "Delivered" });
    expect(await status()).toBe("entregue");
  });

  it("um type diferente com state mapeável faz o mesmo", async () => {
    await sentFromPhone();
    await update({ type: "Receipt", state: "Delivered" });
    expect(await status()).toBe("entregue");
  });

  it("vale para cada id da lista", async () => {
    await sentFromPhone();
    await run("enviada-pela-api");
    await update({
      event: {
        ...(uazapiFixture("lida").event as object),
        MessageIDs: ["3EB0CELULAR01", "3EB0API000001", "3EB0DESCONHECIDA"],
      },
    });
    expect((await messages()).map((m) => m.status)).toEqual(["lida", "lida"]);
  });

  it("GroupReceipts e DeletedMessage são ignorados", async () => {
    await sentFromPhone();
    pub.published.length = 0;
    for (const type of ["GroupReceipts", "DeletedMessage"]) {
      const ev = await update({ type });
      expect((await reloadEvent(db, ev.id))?.processedAt).toBeInstanceOf(Date);
    }
    expect(await status()).toBe("enviada");
    expect(pub.published).toEqual([]);
  });

  it("mensagem recebida não ganha estado de entrega", async () => {
    await run("texto");
    await update({
      event: { ...(uazapiFixture("lida").event as object), MessageIDs: ["3EB0TEXTO0001"] },
    });
    expect(await status()).toBeNull();
  });
});

describe("conexão", () => {
  const connection = (status: string, extra?: Record<string, unknown>) =>
    run("conexao-desligada", {
      instance: { ...(uazapiFixture("conexao-desligada").instance as object), status },
      ...extra,
    });

  it("conexão desligada marca desconectada e publica", async () => {
    const ev = await run("conexao-desligada");

    expect((await reloadEvent(db, ev.id))?.error).toBeNull();
    const c = await reloadConnection(db, connId);
    expect(c?.status).toBe("disconnected");
    expect(c?.lastEventAt).toBeInstanceOf(Date);
    expect(pub.published).toEqual([
      {
        orgId,
        event: { type: "connection.updated", connectionId: connId, state: "disconnected" },
      },
    ]);
  });

  it("hibernated conta como desconectada", async () => {
    await connection("hibernated");
    expect((await reloadConnection(db, connId))?.status).toBe("disconnected");
    expect(pub.published.map((p) => p.event)).toEqual([
      { type: "connection.updated", connectionId: connId, state: "disconnected" },
    ]);
  });

  it("conectada grava o telefone do dono e publica", async () => {
    const seeded = await seedUazapiConnection(db, "connecting");
    orgId = seeded.orgId;
    connId = seeded.conn.id;

    await connection("connected");

    const c = await reloadConnection(db, connId);
    expect(c).toMatchObject({ status: "connected", phone: "+5511999990000" });
    expect(pub.published.map((p) => p.event)).toEqual([
      { type: "connection.updated", connectionId: connId, state: "connected" },
    ]);
  });

  it("conectando muda o estado e não mexe no telefone", async () => {
    await schema.withOrg(db, orgId, (tx) =>
      tx
        .update(schema.whatsappConnections)
        .set({ phone: "+5511000000000" })
        .where(eq(schema.whatsappConnections.id, connId)),
    );
    await connection("connecting");
    expect(await reloadConnection(db, connId)).toMatchObject({
      status: "connecting",
      phone: "+5511000000000",
    });
  });

  it("estado que não mudou não publica nada", async () => {
    await connection("connected");
    expect(pub.published).toEqual([]);
    expect((await reloadConnection(db, connId))?.status).toBe("connected");
  });

  it("estado desconhecido é ignorado", async () => {
    const ev = await connection("algo-novo");
    expect((await reloadEvent(db, ev.id))?.processedAt).toBeInstanceOf(Date);
    expect((await reloadConnection(db, connId))?.status).toBe("connected");
    expect(pub.published).toEqual([]);
  });
});

describe("mapUazapiState", () => {
  it.each([
    ["Delivered", "entregue"],
    ["Read", "lida"],
    ["Played", "lida"],
    ["Sent", null],
    ["", null],
    [undefined, null],
    [3, null],
  ])("%s → %s", (raw, expected) => {
    expect(mapUazapiState(raw)).toBe(expected);
  });
});

describe("mapUazapiConnectionStatus", () => {
  it.each([
    ["connected", "connected"],
    ["connecting", "connecting"],
    ["disconnected", "disconnected"],
    ["hibernated", "disconnected"],
    ["open", null],
    ["constructor", null],
    ["", null],
    [undefined, null],
    [1, null],
  ])("%s → %s", (raw, expected) => {
    expect(mapUazapiConnectionStatus(raw)).toBe(expected);
  });
});
