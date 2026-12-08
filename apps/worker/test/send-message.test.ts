import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { processEvolutionEvent } from "../src/evolution/process-event.ts";
import { fakePublisher, fixture, seedConnection, seedEvent, testDb } from "./helpers.ts";

const db: Db = testDb();
afterAll(() => db.$client.end());

let orgId: string;
let connId: string;
let pub: ReturnType<typeof fakePublisher>;

beforeEach(async () => {
  const seeded = await seedConnection(db, "connected");
  orgId = seeded.orgId;
  connId = seeded.conn.id;
  pub = fakePublisher();
});

async function run(name: string, override?: Record<string, unknown>) {
  const ev = await seedEvent(db, orgId, connId, { ...fixture(name), ...override });
  await processEvolutionEvent({ db, publish: pub.publish }, ev.id);
}

const all = <T>(fn: (tx: schema.Tx) => Promise<T>) => schema.withSuperadmin(db, fn);
const messages = () => all((tx) => tx.select().from(schema.messages));

async function seedAgent(active = true) {
  const [agent] = await schema.withOrg(db, orgId, (tx) =>
    tx.insert(schema.agents).values({ organizationId: orgId, name: "Ana", active }).returning(),
  );
  if (!agent) throw new Error("sem agente");
  return agent;
}

/** Mesmo payload com outro texto: a mensagem da Ana em send.message vista como upsert. */
const upsertOfAnaMessage = () => {
  const send = fixture("send.message");
  return { event: "messages.upsert", data: send.data };
};

describe("autoria de mensagens enviadas de fora do CRM", () => {
  it("SEND_MESSAGE com agente ativo: autor agent:<id>, não zera não lidas", async () => {
    const agent = await seedAgent();
    await run("messages.upsert.text");
    await run("send.message");
    const out = (await messages()).find((m) => m.direction === "out");
    expect(out).toMatchObject({
      author: `agent:${agent.id}`,
      status: "enviada",
      text: "Oi! Sou a Ana, da Be essence.",
    });
    const [conv] = await all((tx) => tx.select().from(schema.conversations));
    expect(conv?.unread).toBe(1);
  });

  it("SEND_MESSAGE sem agente ativo: team_phone", async () => {
    await seedAgent(false);
    await run("send.message");
    const [msg] = await messages();
    expect(msg?.author).toBe("team_phone");
  });

  it("MESSAGES_UPSERT do celular: team_phone", async () => {
    await seedAgent();
    await run("messages.upsert.fromme");
    const [msg] = await messages();
    expect(msg?.author).toBe("team_phone");
  });

  it("upsert antes do SEND_MESSAGE: a mesma mensagem passa a ser do agente", async () => {
    const agent = await seedAgent();
    await run("messages.upsert.fromme", upsertOfAnaMessage());
    expect((await messages())[0]?.author).toBe("team_phone");
    pub.published.length = 0;

    await run("send.message");
    const list = await messages();
    expect(list).toHaveLength(1);
    expect(list[0]?.author).toBe(`agent:${agent.id}`);
    expect(pub.published.map((p) => p.event.type)).toEqual(["message.updated"]);
  });

  it("SEND_MESSAGE antes do upsert: continua do agente", async () => {
    const agent = await seedAgent();
    await run("send.message");
    await run("messages.upsert.fromme", upsertOfAnaMessage());
    const list = await messages();
    expect(list).toHaveLength(1);
    expect(list[0]?.author).toBe(`agent:${agent.id}`);
  });

  it("mensagem do CRM (user:<id>) já com waMessageId: autor não muda", async () => {
    await seedAgent();
    await run("messages.upsert.text");
    await all((tx) =>
      tx.update(schema.messages).set({
        waMessageId: "3EB0ANA0001",
        author: "user:u1",
        direction: "out",
      }),
    );
    await run("send.message");
    const list = await messages();
    expect(list).toHaveLength(1);
    expect(list[0]?.author).toBe("user:u1");
  });

  it("eco do envio pelo CRM antes de gravar o waMessageId: casa com a mensagem pendente", async () => {
    await seedAgent();
    await run("messages.upsert.text");
    const [inbound] = await messages();
    if (!inbound) throw new Error("sem mensagem");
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
          text: "Oi! Sou a Ana, da Be essence.",
          status: "enviando",
          sentAt: new Date(),
        })
        .returning(),
    );
    pub.published.length = 0;

    await run("send.message");
    const list = await messages();
    expect(list).toHaveLength(2);
    const crm = list.find((m) => m.id === pending?.id);
    expect(crm).toMatchObject({ waMessageId: "3EB0ANA0001", author: "user:u1", status: "enviada" });
    expect(pub.published.map((p) => p.event.type)).toEqual(["message.updated"]);
  });
});

describe("eco de envio pela caixa que o CRM deu como falho", () => {
  async function crmMessage(status: "enviando" | "falhou", error: string | null = null) {
    const [inbound] = await messages();
    if (!inbound) throw new Error("sem mensagem recebida");
    const [row] = await schema.withOrg(db, orgId, (tx) =>
      tx
        .insert(schema.messages)
        .values({
          organizationId: orgId,
          conversationId: inbound.conversationId,
          connectionId: connId,
          direction: "out",
          author: "user:u1",
          type: "text",
          text: "Oi! Sou a Ana, da Be essence.",
          status,
          error,
          sentAt: new Date(),
        })
        .returning(),
    );
    if (!row) throw new Error("sem mensagem do CRM");
    return row;
  }

  it("eco depois do tempo esgotado: a mensagem 'falhou' vira 'enviada', sem virar mensagem da Ana", async () => {
    await seedAgent();
    await run("messages.upsert.text");
    const failed = await crmMessage("falhou", "O WhatsApp não respondeu a tempo");
    pub.published.length = 0;

    await run("send.message");

    const list = await messages();
    expect(list).toHaveLength(2);
    expect(list.find((m) => m.id === failed.id)).toMatchObject({
      waMessageId: "3EB0ANA0001",
      author: "user:u1",
      status: "enviada",
      error: null,
    });
    expect(pub.published.map((p) => p.event)).toEqual([
      {
        type: "message.updated",
        conversationId: failed.conversationId,
        messageId: failed.id,
        status: "enviada",
      },
    ]);
  });

  it("com uma falha antiga e um envio pendente do mesmo texto, o eco casa com o pendente", async () => {
    await run("messages.upsert.text");
    const failed = await crmMessage("falhou", "O WhatsApp recusou o envio (HTTP 500)");
    const pending = await crmMessage("enviando");

    await run("send.message");

    const list = await messages();
    expect(list.find((m) => m.id === pending.id)).toMatchObject({
      waMessageId: "3EB0ANA0001",
      status: "enviada",
    });
    expect(list.find((m) => m.id === failed.id)).toMatchObject({
      waMessageId: null,
      status: "falhou",
    });
  });
});
