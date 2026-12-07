import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import type { Storage } from "@nexo/storage";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { processEvolutionEvent } from "../src/evolution/process-event.ts";
import { downloadMedia, markMediaFailed } from "../src/media/download.ts";
import { fakePublisher, fixture, seedConnection, seedEvent, testDb } from "./helpers.ts";

const db: Db = testDb();
afterAll(() => db.$client.end());

function memoryStorage() {
  const objects = new Map<string, { body: Uint8Array; contentType: string }>();
  const storage: Storage = {
    driver: "local",
    async putObject(key, body, contentType) {
      objects.set(key, { body, contentType });
    },
    async getObject(key) {
      return objects.get(key) ?? null;
    },
    async getSignedUrl(key) {
      return `memory://${key}`;
    },
  };
  return { objects, storage };
}

let orgId: string;
let messageId: string;
let conversationId: string;

beforeEach(async () => {
  const seeded = await seedConnection(db, "connected");
  orgId = seeded.orgId;
  const ev = await seedEvent(db, orgId, seeded.conn.id, fixture("messages.upsert.image"));
  await processEvolutionEvent({ db, publish: async () => {}, enqueueMedia: async () => {} }, ev.id);
  const [msg] = await schema.withSuperadmin(db, (tx) => tx.select().from(schema.messages));
  if (!msg) throw new Error("sem mensagem");
  messageId = msg.id;
  conversationId = msg.conversationId;
});

describe("downloadMedia", () => {
  it("baixa o base64 da Evolution, grava no bucket e marca pronta", async () => {
    const calls: unknown[] = [];
    const evolution = {
      async getBase64FromMediaMessage(instance: string, message: { key: { id: string } }) {
        calls.push({ instance, message });
        return { base64: Buffer.from("jpeg-bytes").toString("base64"), mimetype: "image/jpeg" };
      },
    };
    const { objects, storage } = memoryStorage();
    const pub = fakePublisher();

    await downloadMedia(
      { db, evolution, storage, publish: pub.publish },
      { organizationId: orgId, messageId },
    );

    expect(calls).toEqual([{ instance: "nexo-dev", message: { key: { id: "3EB0IMAGEM0001" } } }]);
    const key = `org/${orgId}/media/${messageId}`;
    expect(new TextDecoder().decode(objects.get(key)?.body)).toBe("jpeg-bytes");
    expect(objects.get(key)?.contentType).toBe("image/jpeg");

    const [msg] = await schema.withSuperadmin(db, (tx) => tx.select().from(schema.messages));
    expect(msg).toMatchObject({ mediaStatus: "pronta", mediaKey: key, mediaSize: 10 });
    expect(pub.published).toEqual([
      { orgId, event: { type: "message.updated", conversationId, messageId, status: "recebida" } },
    ]);
  });

  it("mídia já pronta não baixa de novo", async () => {
    await schema.withSuperadmin(db, (tx) =>
      tx.update(schema.messages).set({ mediaStatus: "pronta", mediaKey: "k" }),
    );
    let called = false;
    const evolution = {
      async getBase64FromMediaMessage() {
        called = true;
        return { base64: "", mimetype: "" };
      },
    };
    await downloadMedia(
      { db, evolution, storage: memoryStorage().storage, publish: async () => {} },
      { organizationId: orgId, messageId },
    );
    expect(called).toBe(false);
  });

  it("falha da Evolution lança (o BullMQ tenta de novo)", async () => {
    const evolution = {
      async getBase64FromMediaMessage(): Promise<{ base64: string; mimetype: string }> {
        throw new Error("Evolution 500");
      },
    };
    await expect(
      downloadMedia(
        { db, evolution, storage: memoryStorage().storage, publish: async () => {} },
        { organizationId: orgId, messageId },
      ),
    ).rejects.toThrow("Evolution 500");
  });

  it("markMediaFailed marca falhou e avisa a tela", async () => {
    const pub = fakePublisher();
    await markMediaFailed({ db, publish: pub.publish }, { organizationId: orgId, messageId });
    const [msg] = await schema.withSuperadmin(db, (tx) => tx.select().from(schema.messages));
    expect(msg?.mediaStatus).toBe("falhou");
    expect(pub.published).toHaveLength(1);
  });
});
