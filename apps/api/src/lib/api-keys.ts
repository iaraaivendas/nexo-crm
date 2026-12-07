import { createHash, randomInt } from "node:crypto";
import * as schema from "@nexo/db";
import { and, eq, isNull } from "drizzle-orm";

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const KEY_SHAPE = /^nexo_[0-9A-Za-z]{40}$/;

export const hashApiKey = (plain: string) => createHash("sha256").update(plain).digest("hex");

/** `nexo_` + 40 caracteres base62; o texto puro só sai daqui, uma vez. */
export function generateApiKey(): { plain: string; prefix: string; hash: string } {
  let body = "";
  for (let i = 0; i < 40; i++) body += ALPHABET[randomInt(ALPHABET.length)];
  const plain = `nexo_${body}`;
  return { plain, prefix: plain.slice(0, 12), hash: hashApiKey(plain) };
}

/** Chave válida e não revogada → organização e agente; marca o último uso. */
export async function authenticateApiKey(
  db: schema.Db,
  plain: string,
): Promise<{ orgId: string; agentId: string } | null> {
  if (!KEY_SHAPE.test(plain)) return null;
  const k = schema.apiKeys;
  return schema.withSuperadmin(db, async (tx) => {
    const [row] = await tx
      .select({ id: k.id, orgId: k.organizationId, agentId: k.agentId })
      .from(k)
      .where(and(eq(k.hash, hashApiKey(plain)), isNull(k.revokedAt)));
    if (!row) return null;
    await tx.update(k).set({ lastUsedAt: new Date() }).where(eq(k.id, row.id));
    return { orgId: row.orgId, agentId: row.agentId };
  });
}
