import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { createLocalStorage } from "./local.ts";
import { createR2Storage, type R2Config } from "./r2.ts";
import type { Storage } from "./types.ts";

export interface StorageConfig {
  /** R2 só quando as quatro variáveis R2_* existem; senão, disco local. */
  r2: R2Config | null;
  localDir: string;
}

/** Pasta padrão do disco local: `<raiz do repositório>/.data/storage`. */
export const DEFAULT_LOCAL_DIR = resolve(import.meta.dirname, "../../../.data/storage");

export function storageConfigFromEnv(env: Record<string, string | undefined>): StorageConfig {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = env;
  const r2 =
    R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET
      ? {
          accountId: R2_ACCOUNT_ID,
          accessKeyId: R2_ACCESS_KEY_ID,
          secretAccessKey: R2_SECRET_ACCESS_KEY,
          bucket: R2_BUCKET,
        }
      : null;
  return { r2, localDir: env.STORAGE_LOCAL_DIR || DEFAULT_LOCAL_DIR };
}

export function createStorage(
  config: StorageConfig,
  opts: { encryptionKey: string; publicBaseUrl: string },
): Storage {
  if (config.r2) return createR2Storage(config.r2);
  const signingKey = createHash("sha256")
    .update(`nexo-media-url:${opts.encryptionKey}`)
    .digest("hex");
  return createLocalStorage({
    dir: config.localDir,
    signingKey,
    publicBaseUrl: opts.publicBaseUrl,
  });
}
