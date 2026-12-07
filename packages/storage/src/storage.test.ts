import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createLocalStorage,
  createR2Storage,
  createStorage,
  DEFAULT_LOCAL_DIR,
  mediaKey,
  storageConfigFromEnv,
} from "./index.ts";

const signingKey = "chave-de-assinatura-de-teste";

function local() {
  const dir = mkdtempSync(join(tmpdir(), "nexo-storage-"));
  return createLocalStorage({ dir, signingKey, publicBaseUrl: "http://localhost:5173" });
}

function query(url: string) {
  const u = new URL(url);
  return {
    key: u.searchParams.get("key") ?? "",
    exp: u.searchParams.get("exp") ?? "",
    sig: u.searchParams.get("sig") ?? "",
  };
}

describe("mediaKey", () => {
  it("monta org/<orgId>/media/<messageId>", () => {
    expect(mediaKey("org-1", "msg-1")).toBe("org/org-1/media/msg-1");
  });
});

describe("armazenamento local", () => {
  it("grava, assina e lê de volta com o tipo", async () => {
    const s = local();
    await s.putObject("org/o1/media/m1", new TextEncoder().encode("oi"), "image/jpeg");
    const url = await s.getSignedUrl("org/o1/media/m1", 900);
    expect(url.startsWith("http://localhost:5173/api/media?")).toBe(true);
    const { key, exp, sig } = query(url);
    const file = await s.read(key, exp, sig);
    expect(file?.contentType).toBe("image/jpeg");
    expect(new TextDecoder().decode(file?.body)).toBe("oi");
  });

  it("assinatura adulterada não lê", async () => {
    const s = local();
    await s.putObject("org/o1/media/m1", new Uint8Array([1]), "image/png");
    const { key, exp } = query(await s.getSignedUrl("org/o1/media/m1"));
    expect(await s.read(key, exp, "x".repeat(43))).toBeNull();
  });

  it("chave trocada não lê com a assinatura de outra", async () => {
    const s = local();
    await s.putObject("org/o1/media/m1", new Uint8Array([1]), "image/png");
    await s.putObject("org/o2/media/m2", new Uint8Array([2]), "image/png");
    const { exp, sig } = query(await s.getSignedUrl("org/o1/media/m1"));
    expect(await s.read("org/o2/media/m2", exp, sig)).toBeNull();
  });

  it("URL vencida não lê", async () => {
    const s = local();
    await s.putObject("org/o1/media/m1", new Uint8Array([1]), "image/png");
    const { key, exp, sig } = query(await s.getSignedUrl("org/o1/media/m1", -1));
    expect(await s.read(key, exp, sig)).toBeNull();
  });

  it("getObject devolve o conteúdo ou null", async () => {
    const s = local();
    await s.putObject("org/o1/media/m1", new TextEncoder().encode("doc"), "application/pdf");
    const file = await s.getObject("org/o1/media/m1");
    expect(file?.contentType).toBe("application/pdf");
    expect(new TextDecoder().decode(file?.body)).toBe("doc");
    expect(await s.getObject("org/o1/media/nao-existe")).toBeNull();
  });

  it("recusa chave que sai da pasta", async () => {
    const s = local();
    await expect(s.putObject("../fora", new Uint8Array([1]), "text/plain")).rejects.toThrow();
  });
});

describe("R2", () => {
  const config = {
    accountId: "conta123",
    accessKeyId: "AKIDEXEMPLO",
    secretAccessKey: "segredo",
    bucket: "nexo-media",
  };

  it("URL assinada aponta para o objeto e vence em 15 min", async () => {
    const s = createR2Storage(config);
    const url = new URL(await s.getSignedUrl("org/o1/media/m1", 900));
    expect(url.origin).toBe("https://conta123.r2.cloudflarestorage.com");
    expect(url.pathname).toBe("/nexo-media/org/o1/media/m1");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("putObject faz PUT assinado com o tipo do arquivo", async () => {
    const calls: Request[] = [];
    const s = createR2Storage({
      ...config,
      fetch: async (input, init) => {
        calls.push(new Request(input, init));
        return new Response(null, { status: 200 });
      },
    });
    await s.putObject("org/o1/media/m1", new Uint8Array([1, 2, 3]), "audio/ogg");
    expect(calls).toHaveLength(1);
    const req = calls[0];
    expect(req?.method).toBe("PUT");
    expect(req?.url).toBe("https://conta123.r2.cloudflarestorage.com/nexo-media/org/o1/media/m1");
    expect(req?.headers.get("content-type")).toBe("audio/ogg");
    expect(req?.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 /);
  });

  it("getObject faz GET assinado; 404 vira null", async () => {
    const calls: Request[] = [];
    const s = createR2Storage({
      ...config,
      fetch: async (input, init) => {
        const req = new Request(input, init);
        calls.push(req);
        return req.url.endsWith("/m1")
          ? new Response("abc", { status: 200, headers: { "content-type": "audio/ogg" } })
          : new Response("", { status: 404 });
      },
    });
    const file = await s.getObject("org/o1/media/m1");
    expect(calls[0]?.method).toBe("GET");
    expect(calls[0]?.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 /);
    expect(file?.contentType).toBe("audio/ogg");
    expect(new TextDecoder().decode(file?.body)).toBe("abc");
    expect(await s.getObject("org/o1/media/m2")).toBeNull();
  });

  it("putObject com resposta de erro lança", async () => {
    const s = createR2Storage({
      ...config,
      fetch: async () => new Response("negado", { status: 403 }),
    });
    await expect(s.putObject("k", new Uint8Array([1]), "image/png")).rejects.toThrow(/403/);
  });
});

describe("storageConfigFromEnv", () => {
  it("usa R2 só com as quatro variáveis", () => {
    const full = {
      R2_ACCOUNT_ID: "a",
      R2_ACCESS_KEY_ID: "b",
      R2_SECRET_ACCESS_KEY: "c",
      R2_BUCKET: "d",
    };
    expect(storageConfigFromEnv(full).r2).toMatchObject({ accountId: "a", bucket: "d" });
    expect(storageConfigFromEnv({ ...full, R2_BUCKET: "" }).r2).toBeNull();
  });

  it("disco local por padrão, com pasta configurável", () => {
    expect(storageConfigFromEnv({}).localDir).toBe(DEFAULT_LOCAL_DIR);
    expect(storageConfigFromEnv({ STORAGE_LOCAL_DIR: "/dados" }).localDir).toBe("/dados");
    const s = createStorage(storageConfigFromEnv({}), {
      encryptionKey: "k",
      publicBaseUrl: "http://x",
    });
    expect(s.driver).toBe("local");
  });
});
