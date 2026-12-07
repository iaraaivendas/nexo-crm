import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** Chave só de desenvolvimento (produção exige APP_ENCRYPTION_KEY). */
export const DEV_ENCRYPTION_KEY = "ZGV2LWtleS1uYW8tdXNlLWVtLXByb2R1Y2FvLTAxMjM=";

/** AES-256-GCM. Formato: v1:<iv>:<tag>:<cifra>, tudo em base64. */
export function createCipher(keyBase64: string) {
  const key = Buffer.from(keyBase64, "base64");
  if (key.length !== 32) throw new Error("APP_ENCRYPTION_KEY precisa ter 32 bytes em base64");

  return {
    encrypt(plain: string): string {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return ["v1", iv.toString("base64"), tag.toString("base64"), data.toString("base64")].join(
        ":",
      );
    },
    decrypt(payload: string): string {
      const [version, iv, tag, data] = payload.split(":");
      if (version !== "v1" || !iv || !tag || !data) throw new Error("Texto cifrado inválido");
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
      decipher.setAuthTag(Buffer.from(tag, "base64"));
      return Buffer.concat([
        decipher.update(Buffer.from(data, "base64")),
        decipher.final(),
      ]).toString("utf8");
    },
  };
}

export type Cipher = ReturnType<typeof createCipher>;
