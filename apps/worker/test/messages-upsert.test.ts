import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import type { MediaJob } from "@nexo/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { processEvolutionEvent } from "../src/evolution/process-event.ts";
import {
  fakePublisher,
  fixture,
  reloadEvent,
  seedConnection,
  seedEvent,
  testDb,
  waitForLockWait,
} from "./helpers.ts";

const db: Db = testDb();
afterAll(() => db.$client.end());

let orgId: string;
let connId: string;
let pub: ReturnType<typeof fakePublisher>;
let jobs: MediaJob[];

beforeEach(async () => {
  const seeded = await seedConnection(db, "connected");
  orgId = seeded.orgId;
  connId = seeded.conn.id;
  pub = fakePublisher();
  jobs = [];
});

async function run(name: string, override?: Record<string, unknown>) {
  const ev = await seedEvent(db, orgId, connId, { ...fixture(name), ...override });
  await processEvolutionEvent(
    { db, publish: pub.publish, enqueueMedia: async (job) => void jobs.push(job) },
    ev.id,
  );
  return ev;
}

const all = <T>(fn: (tx: schema.Tx) => Promise<T>) => schema.withSuperadmin(db, fn);

describe("messages.upsert", () => {
  it("texto cria contato, conversa aberta, mensagem e linha do tempo", async () => {
    const ev = await run("messages.upsert.text");

    const contacts = await all((tx) => tx.select().from(schema.contacts));
    expect(contacts).toHaveLength(1);
    expect(contacts[0]).toMatchObject({
      organizationId: orgId,
      phone: "+5551900000001",
      name: "Paciente Teste",
      waJid: "5551900000001@s.whatsapp.net",
      origin: "whatsapp",
    });

    const conversations = await all((tx) => tx.select().from(schema.conversations));
    expect(conversations).toHaveLength(1);
    expect(conversations[0]).toMatchObject({
      contactId: contacts[0]?.id,
      connectionId: connId,
      status: "aberta",
      unread: 1,
      lastMessagePreview: "Oi, quero saber do procedimento",
    });
    expect(conversations[0]?.awaitingSince?.toISOString()).toBe(
      new Date(1796656800 * 1000).toISOString(),
    );

    const messages = await all((tx) => tx.select().from(schema.messages));
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      conversationId: conversations[0]?.id,
      waMessageId: "3EB0TEXTO0001",
      direction: "in",
      author: "contact",
      type: "text",
      text: "Oi, quero saber do procedimento",
      status: null,
    });

    const timeline = await all((tx) => tx.select().from(schema.timelineEvents));
    expect(timeline).toHaveLength(1);
    expect(timeline[0]).toMatchObject({ type: "mensagem", contactId: contacts[0]?.id });
    expect(timeline[0]?.data).toMatchObject({
      conversationId: conversations[0]?.id,
      count: 1,
      in: 1,
      out: 0,
      authors: { contact: 1 },
    });

    expect(pub.published).toEqual([
      {
        orgId,
        event: {
          type: "message.created",
          conversationId: conversations[0]?.id,
          messageId: messages[0]?.id,
          direction: "in",
        },
      },
    ]);

    const [after] = await all((tx) =>
      tx.select().from(schema.webhookEvents).where(eq(schema.webhookEvents.id, ev.id)),
    );
    expect(after?.error).toBeNull();
    expect(after?.processedAt).toBeInstanceOf(Date);
  });

  it("o mesmo evento duas vezes grava uma mensagem só", async () => {
    await run("messages.upsert.text");
    await run("messages.upsert.text");
    expect(await all((tx) => tx.select().from(schema.messages))).toHaveLength(1);
    const [conv] = await all((tx) => tx.select().from(schema.conversations));
    expect(conv?.unread).toBe(1);
    expect(pub.published).toHaveLength(1);
  });

  it("grupo, status e newsletter não criam nada", async () => {
    for (const name of ["group", "status", "newsletter"]) {
      const ev = await run(`messages.upsert.${name}`);
      const [after] = await all((tx) =>
        tx.select().from(schema.webhookEvents).where(eq(schema.webhookEvents.id, ev.id)),
      );
      expect(after?.error).toBeNull();
    }
    expect(await all((tx) => tx.select().from(schema.contacts))).toHaveLength(0);
    expect(await all((tx) => tx.select().from(schema.conversations))).toHaveLength(0);
    expect(await all((tx) => tx.select().from(schema.messages))).toHaveLength(0);
    expect(pub.published).toHaveLength(0);
  });

  it("imagem grava mídia pendente e enfileira o download", async () => {
    await run("messages.upsert.image");
    const [msg] = await all((tx) => tx.select().from(schema.messages));
    expect(msg).toMatchObject({
      type: "image",
      text: "Foto do antes",
      mediaMime: "image/jpeg",
      mediaStatus: "pendente",
      mediaKey: null,
    });
    expect(jobs).toEqual([{ organizationId: orgId, messageId: msg?.id }]);
  });

  it("conversa resolvida volta a aberta quando o contato escreve", async () => {
    await run("messages.upsert.text");
    await all((tx) =>
      tx
        .update(schema.conversations)
        .set({ status: "resolvida", resolvedAt: new Date(), unread: 0 }),
    );
    const second = structuredClone(fixture("messages.upsert.text")) as {
      data: { key: { id: string } };
    };
    second.data.key.id = "3EB0TEXTO0002";
    await run("messages.upsert.text", { data: second.data });

    const [conv] = await all((tx) => tx.select().from(schema.conversations));
    expect(conv).toMatchObject({ status: "aberta", unread: 1, resolvedAt: null });
    expect(await all((tx) => tx.select().from(schema.conversations))).toHaveLength(1);
    const [tl] = await all((tx) => tx.select().from(schema.timelineEvents));
    expect(tl?.data).toMatchObject({ count: 2, in: 2, authors: { contact: 2 } });
  });

  it("enviada pelo celular: autor team_phone, zera não lidas e não troca o nome do contato", async () => {
    await run("messages.upsert.text");
    await run("messages.upsert.fromme");
    const msgs = await all((tx) => tx.select().from(schema.messages));
    const out = msgs.find((m) => m.direction === "out");
    expect(out).toMatchObject({ author: "team_phone", status: "enviada", type: "text" });
    const [conv] = await all((tx) => tx.select().from(schema.conversations));
    expect(conv).toMatchObject({
      unread: 0,
      awaitingSince: null,
      lastMessagePreview: "Olá! Temos horário amanhã.",
    });
    const [contact] = await all((tx) => tx.select().from(schema.contacts));
    expect(contact?.name).toBe("Paciente Teste");
  });

  it("primeira mensagem do celular para número novo cria contato com o telefone como nome", async () => {
    await run("messages.upsert.fromme");
    const [contact] = await all((tx) => tx.select().from(schema.contacts));
    expect(contact).toMatchObject({ phone: "+5551900000001", name: "+5551900000001" });
    await run("messages.upsert.text");
    const [renamed] = await all((tx) => tx.select().from(schema.contacts));
    expect(renamed?.name).toBe("Paciente Teste");
  });

  it("@lid com número alternativo casa pelo telefone; sem número, pelo JID", async () => {
    await run("messages.upsert.lid");
    const [c1] = await all((tx) => tx.select().from(schema.contacts));
    expect(c1).toMatchObject({ phone: "+5551900000002", waJid: "112233445566778@lid" });

    const noPhone = structuredClone(fixture("messages.upsert.lid")) as {
      data: { key: Record<string, unknown> };
    };
    noPhone.data.key = { remoteJid: "999000111@lid", fromMe: false, id: "3EB0LID0002" };
    await run("messages.upsert.lid", { data: noPhone.data });
    noPhone.data.key.id = "3EB0LID0003";
    await run("messages.upsert.lid", { data: noPhone.data });

    const contacts = await all((tx) => tx.select().from(schema.contacts));
    expect(contacts).toHaveLength(2);
    expect(contacts.find((c) => c.waJid === "999000111@lid")).toMatchObject({ phone: null });
    expect(await all((tx) => tx.select().from(schema.conversations))).toHaveLength(2);
  });
});

describe("@lid de contato já conhecido pelo número", () => {
  /** Mesma pessoa, mesmo @lid, sem o número alternativo (o WhatsApp nem sempre manda). */
  const lidOnly = (id: string, remoteJid = "112233445566778@lid") => {
    const base = structuredClone(fixture("messages.upsert.lid")) as {
      data: { key: Record<string, unknown> };
    };
    base.data.key = { remoteJid, fromMe: false, id };
    return { data: base.data };
  };

  it("@lid com número e depois o mesmo @lid sem número: um contato e uma conversa", async () => {
    await run("messages.upsert.lid");
    await run("messages.upsert.lid", lidOnly("3EB0LID0002"));

    const contacts = await all((tx) => tx.select().from(schema.contacts));
    expect(contacts).toHaveLength(1);
    expect(contacts[0]).toMatchObject({ phone: "+5551900000002", waJid: "112233445566778@lid" });
    const conversations = await all((tx) => tx.select().from(schema.conversations));
    expect(conversations).toHaveLength(1);
    expect(await all((tx) => tx.select().from(schema.messages))).toHaveLength(2);
  });

  it("contato que já escrevia pelo número aprende o @lid e continua o mesmo", async () => {
    const viaPhone = structuredClone(fixture("messages.upsert.text")) as {
      data: { key: Record<string, unknown> };
    };
    viaPhone.data.key = {
      remoteJid: "5551900000002@s.whatsapp.net",
      fromMe: false,
      id: "3EB0NUM0001",
    };
    await run("messages.upsert.text", { data: viaPhone.data });
    await run("messages.upsert.lid");
    await run("messages.upsert.lid", lidOnly("3EB0LID0002"));

    const contacts = await all((tx) => tx.select().from(schema.contacts));
    expect(contacts).toHaveLength(1);
    expect(contacts[0]).toMatchObject({ phone: "+5551900000002", waJid: "112233445566778@lid" });
    expect(await all((tx) => tx.select().from(schema.conversations))).toHaveLength(1);
  });
});

describe("corrida com outras filas", () => {
  /** Processa o evento enquanto `hold` mantém outra transação aberta (sem commit). */
  async function runWhileHeld(name: string, hold: (tx: schema.Tx) => Promise<unknown>) {
    const ev = await seedEvent(db, orgId, connId, fixture(name));
    let processing: Promise<void> | undefined;
    try {
      await schema.withOrg(db, orgId, async (tx) => {
        await hold(tx);
        processing = processEvolutionEvent(
          { db, publish: pub.publish, enqueueMedia: async (job) => void jobs.push(job) },
          ev.id,
        );
        await waitForLockWait(db);
      });
    } finally {
      await processing;
    }
    return reloadEvent(db, ev.id);
  }

  it("contato criado ao mesmo tempo pela fila da Ana: a primeira mensagem chega na caixa", async () => {
    const ev = await runWhileHeld("messages.upsert.text", (tx) =>
      tx.insert(schema.contacts).values({
        organizationId: orgId,
        name: "Paciente (Ana)",
        phone: "+5551900000001",
        origin: "agent",
      }),
    );
    expect(ev?.error).toBeNull();
    expect(ev?.processedAt).toBeInstanceOf(Date);
    const contacts = await all((tx) => tx.select().from(schema.contacts));
    expect(contacts).toHaveLength(1);
    const messages = await all((tx) => tx.select().from(schema.messages));
    expect(messages).toHaveLength(1);
    const [conversation] = await all((tx) => tx.select().from(schema.conversations));
    expect(conversation?.contactId).toBe(contacts[0]?.id);
  });

  it("conversa aberta ao mesmo tempo pela equipe: a mensagem entra nela e conta como não lida", async () => {
    const [contact] = await schema.withOrg(db, orgId, (tx) =>
      tx
        .insert(schema.contacts)
        .values({ organizationId: orgId, name: "Paciente Teste", phone: "+5551900000001" })
        .returning(),
    );
    const ev = await runWhileHeld("messages.upsert.text", (tx) =>
      tx.insert(schema.conversations).values({
        organizationId: orgId,
        connectionId: connId,
        contactId: contact?.id ?? "",
      }),
    );
    expect(ev?.error).toBeNull();
    const conversations = await all((tx) => tx.select().from(schema.conversations));
    expect(conversations).toHaveLength(1);
    expect(conversations[0]).toMatchObject({ unread: 1, status: "aberta" });
    const [message] = await all((tx) => tx.select().from(schema.messages));
    expect(message?.conversationId).toBe(conversations[0]?.id);
  });
});

describe("card automático", () => {
  it("contato novo que escreve ganha card no funil padrão, uma vez só", async () => {
    const pipeline = await all((tx) => schema.seedPipelineRa15(tx, orgId));
    await run("messages.upsert.text");
    const base = fixture("messages.upsert.text") as { data: { key: Record<string, unknown> } };
    await run("messages.upsert.text", {
      data: { ...base.data, key: { ...base.data.key, id: "3EB0TEXTO0002" } },
    });

    const deals = await all((tx) => tx.select().from(schema.deals));
    const [conversation] = await all((tx) => tx.select().from(schema.conversations));
    expect(deals).toHaveLength(1);
    expect(deals[0]).toMatchObject({
      pipelineId: pipeline.id,
      conversationId: conversation?.id,
      title: "Paciente Teste",
      origin: "auto",
    });
    expect(pub.published.map((p) => p.event)).toContainEqual({
      type: "deal.moved",
      dealId: deals[0]?.id,
      pipelineId: pipeline.id,
      stageId: deals[0]?.stageId,
    });
  });

  it("mensagem enviada pelo celular da empresa não cria card", async () => {
    await all((tx) => schema.seedPipelineRa15(tx, orgId));
    await run("messages.upsert.fromme");
    expect(await all((tx) => tx.select().from(schema.deals))).toHaveLength(0);
  });
});
