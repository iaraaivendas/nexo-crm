import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import { createCipher, DEV_ENCRYPTION_KEY } from "@nexo/db";
import type { Storage } from "@nexo/storage";
import { UazapiError } from "@nexo/uazapi";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { processEvolutionEvent } from "../src/evolution/process-event.ts";
import {
  downloadMedia,
  fetchMediaUrl,
  MediaRejectedError,
  markMediaFailed,
} from "../src/media/download.ts";
import { fakePublisher, fixture, seedConnection, seedEvent, testDb } from "./helpers.ts";

const db: Db = testDb();
afterAll(() => db.$client.end());

const cipher = createCipher(DEV_ENCRYPTION_KEY);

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
      { db, evolution, uazapi: null, cipher, storage, publish: pub.publish },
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
      {
        db,
        evolution,
        uazapi: null,
        cipher,
        storage: memoryStorage().storage,
        publish: async () => {},
      },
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
        {
          db,
          evolution,
          uazapi: null,
          cipher,
          storage: memoryStorage().storage,
          publish: async () => {},
        },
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

const TOKEN = "tok-secreto-da-instancia";
const WA_ID = "UAZMSG0001";
const FILE_URL = "https://srv.uazapi.com/files/a.jpg";

/** A conexão e a mensagem do `beforeEach` passam a ser da Uazapi: token cifrado e `messageid` puro. */
async function asUazapi(credentialsEncrypted: string | null = cipher.encrypt(TOKEN)) {
  await schema.withSuperadmin(db, async (tx) => {
    await tx.update(schema.whatsappConnections).set({ provider: "uazapi", credentialsEncrypted });
    await tx.update(schema.messages).set({ waMessageId: WA_ID });
  });
}

async function theMessage() {
  const [msg] = await schema.withSuperadmin(db, (tx) => tx.select().from(schema.messages));
  if (!msg) throw new Error("sem mensagem");
  return msg;
}

function fakeUazapi(result: { fileURL: string; mimetype: string | null } | Error) {
  const calls: Array<{ token: string; messageId: string }> = [];
  return {
    calls,
    uazapi: {
      async downloadMedia(token: string, id: string) {
        calls.push({ token, messageId: id });
        if (result instanceof Error) throw result;
        return result;
      },
    },
  };
}

const evolutionNeverCalled = {
  async getBase64FromMediaMessage(): Promise<{ base64: string; mimetype: string }> {
    throw new Error("a Evolution não devia ser chamada");
  },
};

describe("downloadMedia pela Uazapi", () => {
  it("mídia Uazapi pede o link e grava no storage", async () => {
    await asUazapi();
    const { calls, uazapi } = fakeUazapi({ fileURL: FILE_URL, mimetype: "image/jpeg" });
    const fetched: string[] = [];
    const fetchUrl = async (url: string) => {
      fetched.push(url);
      return { body: Buffer.from([1, 2, 3]), contentType: "application/octet-stream" };
    };
    const { objects, storage } = memoryStorage();
    const pub = fakePublisher();

    await downloadMedia(
      { db, evolution: null, uazapi, cipher, storage, publish: pub.publish, fetchUrl },
      { organizationId: orgId, messageId },
    );

    expect(calls).toEqual([{ token: TOKEN, messageId: WA_ID }]);
    expect(fetched).toEqual([FILE_URL]);
    const key = `org/${orgId}/media/${messageId}`;
    expect([...(objects.get(key)?.body ?? [])]).toEqual([1, 2, 3]);
    expect(objects.get(key)?.contentType).toBe("image/jpeg");
    expect(await theMessage()).toMatchObject({
      mediaStatus: "pronta",
      mediaMime: "image/jpeg",
      mediaKey: key,
      mediaSize: 3,
    });
    expect(pub.published).toEqual([
      { orgId, event: { type: "message.updated", conversationId, messageId, status: "recebida" } },
    ]);
  });

  it("sem mimetype da Uazapi usa o do cabeçalho, e depois o da mensagem", async () => {
    await asUazapi();
    const { uazapi } = fakeUazapi({ fileURL: FILE_URL, mimetype: null });
    const withHeader = async () => ({ body: Buffer.from("x"), contentType: "image/png" });
    const withoutHeader = async () => ({ body: Buffer.from("x"), contentType: null });
    const run = (fetchUrl: typeof withHeader | typeof withoutHeader) =>
      downloadMedia(
        {
          db,
          evolution: null,
          uazapi,
          cipher,
          storage: memoryStorage().storage,
          publish: async () => {},
          fetchUrl,
        },
        { organizationId: orgId, messageId },
      );

    await run(withHeader);
    expect((await theMessage()).mediaMime).toBe("image/png");

    await schema.withSuperadmin(db, (tx) =>
      tx.update(schema.messages).set({ mediaStatus: "pendente", mediaMime: "image/jpeg" }),
    );
    await run(withoutHeader);
    expect((await theMessage()).mediaMime).toBe("image/jpeg");
  });

  it("link http é recusado e a mídia fica falhou", async () => {
    await asUazapi();
    const { uazapi } = fakeUazapi({ fileURL: "http://srv.uazapi.com/files/a.jpg", mimetype: null });
    const globalFetch = vi.spyOn(globalThis, "fetch");
    const { objects, storage } = memoryStorage();
    const pub = fakePublisher();

    try {
      await expect(
        downloadMedia(
          { db, evolution: null, uazapi, cipher, storage, publish: pub.publish },
          { organizationId: orgId, messageId },
        ),
      ).resolves.toBeUndefined();
      expect(globalFetch).not.toHaveBeenCalled();
    } finally {
      globalFetch.mockRestore();
    }

    expect(objects.size).toBe(0);
    expect(await theMessage()).toMatchObject({ mediaStatus: "falhou", mediaKey: null });
    expect(pub.published).toEqual([
      { orgId, event: { type: "message.updated", conversationId, messageId, status: "recebida" } },
    ]);
  });

  it("mídia acima do limite é recusada", async () => {
    await asUazapi();
    const { uazapi } = fakeUazapi({ fileURL: FILE_URL, mimetype: "image/jpeg" });
    const tooBig = (async () =>
      new Response(new Uint8Array(5), { headers: { "content-length": "5" } })) as typeof fetch;
    const { objects, storage } = memoryStorage();
    const pub = fakePublisher();

    await downloadMedia(
      {
        db,
        evolution: null,
        uazapi,
        cipher,
        storage,
        publish: pub.publish,
        fetchUrl: (url) => fetchMediaUrl(url, { maxBytes: 4, fetch: tooBig }),
      },
      { organizationId: orgId, messageId },
    );

    expect(objects.size).toBe(0);
    expect((await theMessage()).mediaStatus).toBe("falhou");
    expect(pub.published).toHaveLength(1);
  });

  it("falha da Uazapi lança (o BullMQ tenta de novo) e a mídia continua pendente", async () => {
    await asUazapi();
    const { uazapi } = fakeUazapi(new UazapiError(500, null, null));

    await expect(
      downloadMedia(
        {
          db,
          evolution: null,
          uazapi,
          cipher,
          storage: memoryStorage().storage,
          publish: async () => {},
        },
        { organizationId: orgId, messageId },
      ),
    ).rejects.toThrow("Uazapi respondeu 500");
    expect((await theMessage()).mediaStatus).toBe("pendente");
  });

  it("download do arquivo que falha lança (o BullMQ tenta de novo)", async () => {
    await asUazapi();
    const { uazapi } = fakeUazapi({ fileURL: FILE_URL, mimetype: "image/jpeg" });

    await expect(
      downloadMedia(
        {
          db,
          evolution: null,
          uazapi,
          cipher,
          storage: memoryStorage().storage,
          publish: async () => {},
          fetchUrl: async () => {
            throw new Error("download da mídia respondeu 503");
          },
        },
        { organizationId: orgId, messageId },
      ),
    ).rejects.toThrow("respondeu 503");
    expect((await theMessage()).mediaStatus).toBe("pendente");
  });

  it("arquivo vazio lança", async () => {
    await asUazapi();
    const { uazapi } = fakeUazapi({ fileURL: FILE_URL, mimetype: "image/jpeg" });

    await expect(
      downloadMedia(
        {
          db,
          evolution: null,
          uazapi,
          cipher,
          storage: memoryStorage().storage,
          publish: async () => {},
          fetchUrl: async () => ({ body: Buffer.alloc(0), contentType: null }),
        },
        { organizationId: orgId, messageId },
      ),
    ).rejects.toThrow("mídia vazia");
  });

  it("sem cliente da Uazapi configurado lança e não marca falhou", async () => {
    await asUazapi();

    await expect(
      downloadMedia(
        {
          db,
          evolution: evolutionNeverCalled,
          uazapi: null,
          cipher,
          storage: memoryStorage().storage,
          publish: async () => {},
        },
        { organizationId: orgId, messageId },
      ),
    ).rejects.toThrow("UAZAPI_BASE_URL");
    expect((await theMessage()).mediaStatus).toBe("pendente");
  });

  it("credencial que não decifra lança sem vazar o token nem o erro da cifra", async () => {
    const otherKey = createCipher(Buffer.alloc(32, 7).toString("base64"));
    await asUazapi(otherKey.encrypt(TOKEN));
    const { calls, uazapi } = fakeUazapi({ fileURL: FILE_URL, mimetype: null });

    const error = await downloadMedia(
      {
        db,
        evolution: null,
        uazapi,
        cipher,
        storage: memoryStorage().storage,
        publish: async () => {},
      },
      { organizationId: orgId, messageId },
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(MediaRejectedError);
    const shown = `${(error as Error).message} ${(error as Error).cause ?? ""}`;
    expect(shown).not.toContain(TOKEN);
    expect(shown).not.toMatch(/auth|cipher|cifra|v1:/i);
    expect((error as Error).cause).toBeUndefined();
    expect(calls).toHaveLength(0);
    expect((await theMessage()).mediaStatus).toBe("pendente");
  });

  it("conexão Uazapi sem credencial lança", async () => {
    await asUazapi(null);
    const { calls, uazapi } = fakeUazapi({ fileURL: FILE_URL, mimetype: null });

    await expect(
      downloadMedia(
        {
          db,
          evolution: null,
          uazapi,
          cipher,
          storage: memoryStorage().storage,
          publish: async () => {},
        },
        { organizationId: orgId, messageId },
      ),
    ).rejects.toThrow("sem credencial");
    expect(calls).toHaveLength(0);
  });
});

describe("downloadMedia escolhe o provedor pela conexão", () => {
  it("mídia Evolution continua usando a Evolution", async () => {
    const evoCalls: string[] = [];
    const evolution = {
      async getBase64FromMediaMessage(instance: string) {
        evoCalls.push(instance);
        return { base64: Buffer.from("jpeg-bytes").toString("base64"), mimetype: "image/jpeg" };
      },
    };
    const { uazapi, calls } = fakeUazapi(new Error("a Uazapi não devia ser chamada"));
    let fetched = false;

    await downloadMedia(
      {
        db,
        evolution,
        uazapi,
        cipher,
        storage: memoryStorage().storage,
        publish: async () => {},
        fetchUrl: async () => {
          fetched = true;
          return { body: Buffer.from("x"), contentType: null };
        },
      },
      { organizationId: orgId, messageId },
    );

    expect(evoCalls).toEqual(["nexo-dev"]);
    expect(calls).toHaveLength(0);
    expect(fetched).toBe(false);
    expect((await theMessage()).mediaStatus).toBe("pronta");
  });

  it("mídia Evolution sem cliente da Evolution lança", async () => {
    const { uazapi } = fakeUazapi(new Error("a Uazapi não devia ser chamada"));

    await expect(
      downloadMedia(
        {
          db,
          evolution: null,
          uazapi,
          cipher,
          storage: memoryStorage().storage,
          publish: async () => {},
        },
        { organizationId: orgId, messageId },
      ),
    ).rejects.toThrow("EVOLUTION_BASE_URL");
    expect((await theMessage()).mediaStatus).toBe("pendente");
  });
});

describe("fetchMediaUrl", () => {
  const ok = (
    body: ConstructorParameters<typeof Response>[0],
    headers: Record<string, string> = {},
  ) => (async () => new Response(body, { headers })) as typeof fetch;

  it("devolve o corpo e o content-type", async () => {
    const result = await fetchMediaUrl(FILE_URL, {
      fetch: ok(new Uint8Array([9, 8, 7]), { "content-type": "image/webp" }),
    });
    expect([...result.body]).toEqual([9, 8, 7]);
    expect(result.contentType).toBe("image/webp");
  });

  it("sem content-type devolve null", async () => {
    const result = await fetchMediaUrl(FILE_URL, { fetch: ok(new Uint8Array([1])) });
    expect(result.contentType).toBeNull();
  });

  it.each([
    "http://srv.uazapi.com/a.jpg",
    "file:///etc/passwd",
    "ftp://srv.uazapi.com/a.jpg",
    "isto não é um link",
  ])("recusa %s sem chamar o fetch", async (url) => {
    let called = false;
    const doFetch = (async () => {
      called = true;
      return new Response("x");
    }) as typeof fetch;

    const error = await fetchMediaUrl(url, { fetch: doFetch }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MediaRejectedError);
    expect((error as Error).message).toBe("link de mídia recusado");
    expect(called).toBe(false);
  });

  it("recusa pelo content-length sem ler o corpo", async () => {
    const neverRead = new ReadableStream({
      pull() {
        throw new Error("leu o corpo");
      },
    });
    const error = await fetchMediaUrl(FILE_URL, {
      maxBytes: 10,
      fetch: ok(neverRead, { "content-length": "11" }),
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MediaRejectedError);
    expect((error as Error).message).toBe("mídia acima de 100 MB");
  });

  it("o limite padrão é 100 MB", async () => {
    const error = await fetchMediaUrl(FILE_URL, {
      fetch: ok("x", { "content-length": String(100 * 1024 * 1024 + 1) }),
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MediaRejectedError);

    const exactly = await fetchMediaUrl(FILE_URL, {
      fetch: ok("x", { "content-length": String(100 * 1024 * 1024) }),
    });
    expect(exactly.body.length).toBe(1);
  });

  it("recusa o corpo que passa do limite mesmo sem content-length", async () => {
    let cancelled = false;
    const chunks = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(3));
        controller.enqueue(new Uint8Array(3));
        controller.enqueue(new Uint8Array(3));
      },
      cancel() {
        cancelled = true;
      },
    });
    const error = await fetchMediaUrl(FILE_URL, { maxBytes: 8, fetch: ok(chunks) }).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(MediaRejectedError);
    expect((error as Error).message).toBe("mídia acima de 100 MB");
    expect(cancelled).toBe(true);
  });

  it("aceita o corpo no limite exato", async () => {
    const result = await fetchMediaUrl(FILE_URL, {
      maxBytes: 4,
      fetch: ok(new Uint8Array(4)),
    });
    expect(result.body.length).toBe(4);
  });

  it("resposta com erro lança sem o link e sem recusar", async () => {
    const error = await fetchMediaUrl(`${FILE_URL}?assinatura=segredo`, {
      fetch: (async () => new Response("não", { status: 503 })) as typeof fetch,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(MediaRejectedError);
    expect((error as Error).message).toBe("download da mídia respondeu 503");
  });

  it("redirecionamento para http é recusado; para https é seguido", async () => {
    const seen: string[] = [];
    const doFetch = (async (url: string | URL | Request) => {
      seen.push(String(url));
      if (String(url) === FILE_URL) {
        return new Response(null, { status: 302, headers: { location: "/cdn/a.jpg" } });
      }
      if (String(url) === "https://srv.uazapi.com/cdn/a.jpg") {
        return new Response(null, { status: 302, headers: { location: "http://interno/a.jpg" } });
      }
      return new Response("não devia chegar aqui");
    }) as typeof fetch;

    const error = await fetchMediaUrl(FILE_URL, { fetch: doFetch }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MediaRejectedError);
    expect((error as Error).message).toBe("link de mídia recusado");
    expect(seen).toEqual([FILE_URL, "https://srv.uazapi.com/cdn/a.jpg"]);
  });

  it("redirecionamentos demais lançam", async () => {
    const loop = (async () =>
      new Response(null, { status: 302, headers: { location: FILE_URL } })) as typeof fetch;
    await expect(fetchMediaUrl(FILE_URL, { fetch: loop })).rejects.toThrow(/redirecionamentos/);
  });

  it("estoura o prazo e lança sem recusar", async () => {
    const hang = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as unknown as typeof fetch;

    const error = await fetchMediaUrl(FILE_URL, { fetch: hang, timeoutMs: 20 }).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(MediaRejectedError);
    expect((error as Error).message).toBe("download da mídia não respondeu a tempo");
  });
});
