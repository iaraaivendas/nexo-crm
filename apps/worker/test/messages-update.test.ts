import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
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
  const ev = await seedEvent(db, orgId, connId, fixture("send.message"));
  await processEvolutionEvent({ db, publish: async () => {} }, ev.id);
});

async function update(status: unknown, data?: Record<string, unknown>) {
  const base = fixture("messages.update");
  const ev = await seedEvent(db, orgId, connId, {
    ...base,
    data: data ?? { ...(base.data as object), status },
  });
  await processEvolutionEvent({ db, publish: pub.publish }, ev.id);
  const [after] = await schema.withSuperadmin(db, (tx) =>
    tx.select().from(schema.webhookEvents).where(eq(schema.webhookEvents.id, ev.id)),
  );
  expect(after?.error).toBeNull();
}

const status = async () =>
  (await schema.withSuperadmin(db, (tx) => tx.select().from(schema.messages)))[0]?.status;

describe("messages.update (estados de entrega)", () => {
  it.each([
    ["SERVER_ACK", "enviada"],
    ["DELIVERY_ACK", "entregue"],
    ["READ", "lida"],
    ["PLAYED", "lida"],
    ["ERROR", "falhou"],
  ])("%s → %s", async (evolution, expected) => {
    await update(evolution);
    expect(await status()).toBe(expected);
  });

  it("publica message.updated com o estado novo", async () => {
    await update("DELIVERY_ACK");
    const [msg] = await schema.withSuperadmin(db, (tx) => tx.select().from(schema.messages));
    expect(pub.published).toEqual([
      {
        orgId,
        event: {
          type: "message.updated",
          conversationId: msg?.conversationId,
          messageId: msg?.id,
          status: "entregue",
        },
      },
    ]);
  });

  it("estado não volta atrás: entregue depois de lida continua lida", async () => {
    await update("READ");
    await update("DELIVERY_ACK");
    expect(await status()).toBe("lida");
    expect(pub.published).toHaveLength(1);
  });

  it("formato numérico antigo ({ key, update: { status: 3 } })", async () => {
    await update(null, {
      key: { remoteJid: "5551900000001@s.whatsapp.net", fromMe: true, id: "3EB0ANA0001" },
      update: { status: 3 },
    });
    expect(await status()).toBe("entregue");
  });

  it("lista de atualizações num só evento", async () => {
    const base = fixture("messages.update");
    const ev = await seedEvent(db, orgId, connId, {
      ...base,
      data: [
        { ...(base.data as object), status: "DELIVERY_ACK" },
        { ...(base.data as object), status: "READ" },
      ],
    });
    await processEvolutionEvent({ db, publish: pub.publish }, ev.id);
    expect(await status()).toBe("lida");
  });

  it("mensagem desconhecida ou recebida: ignora sem erro", async () => {
    await update("READ", { keyId: "NAO-EXISTE", status: "READ" });
    expect(await status()).toBe("enviada");
    const inbound = fixture("messages.upsert.text");
    const ev = await seedEvent(db, orgId, connId, inbound);
    await processEvolutionEvent({ db, publish: async () => {} }, ev.id);
    await update("READ", { keyId: "3EB0TEXTO0001", fromMe: false, status: "READ" });
    const received = (
      await schema.withSuperadmin(db, (tx) => tx.select().from(schema.messages))
    ).find((m) => m.direction === "in");
    expect(received?.status).toBeNull();
  });
});
