import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { DEFAULT_URL_TTL, type Storage } from "./types.ts";

export interface LocalConfig {
  dir: string;
  /** Segredo das URLs assinadas (derivado da chave do app). */
  signingKey: string;
  /** Origem pública do app; a API serve `GET /api/media`. */
  publicBaseUrl: string;
}

export interface LocalStorage extends Storage {
  readonly driver: "local";
  /** Lê o arquivo se a assinatura confere e não venceu; senão `null`. */
  read(
    key: string,
    exp: string,
    sig: string,
  ): Promise<{ body: Uint8Array; contentType: string } | null>;
}

/** Disco local com URL assinada por HMAC: desenvolvimento e plano B sem R2. */
export function createLocalStorage(config: LocalConfig): LocalStorage {
  const root = resolve(config.dir);
  const pathFor = (key: string) => {
    const full = resolve(root, key);
    if (!full.startsWith(root + sep)) throw new Error("chave fora da pasta de armazenamento");
    return full;
  };
  const sign = (key: string, exp: string) =>
    createHmac("sha256", config.signingKey).update(`${key}\n${exp}`).digest("base64url");

  return {
    driver: "local",
    async putObject(key, body, contentType) {
      const file = pathFor(key);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, body);
      await writeFile(`${file}.type`, contentType);
    },
    async getObject(key) {
      const file = pathFor(key);
      try {
        const [body, contentType] = await Promise.all([
          readFile(file),
          readFile(`${file}.type`, "utf8"),
        ]);
        return { body, contentType };
      } catch {
        return null;
      }
    },
    async getSignedUrl(key, expiresInSeconds = DEFAULT_URL_TTL) {
      const exp = String(Math.floor(Date.now() / 1000) + expiresInSeconds);
      const params = new URLSearchParams({ key, exp, sig: sign(key, exp) });
      return `${config.publicBaseUrl}/api/media?${params}`;
    },
    async read(key, exp, sig) {
      if (!/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return null;
      const expected = Buffer.from(sign(key, exp));
      const given = Buffer.from(sig);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
      let file: string;
      try {
        file = pathFor(key);
      } catch {
        return null;
      }
      try {
        const [body, contentType] = await Promise.all([
          readFile(file),
          readFile(`${file}.type`, "utf8"),
        ]);
        return { body, contentType };
      } catch {
        return null;
      }
    },
  };
}
