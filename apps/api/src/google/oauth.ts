import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** O `state` do OAuth vale 10 minutos. */
const TTL_MS = 10 * 60_000;

export interface OAuthTarget {
  userId: string;
  orgId: string;
}

const mac = (secret: string, body: string) =>
  createHmac("sha256", `google-oauth-state:${secret}`).update(body).digest("base64url");

/** `state` assinado (HMAC) com quem conectou, em qual organização e até quando vale. */
export function signState(secret: string, target: OAuthTarget, now = Date.now()): string {
  const body = Buffer.from(
    JSON.stringify({
      u: target.userId,
      o: target.orgId,
      e: now + TTL_MS,
      n: randomBytes(9).toString("base64url"),
    }),
  ).toString("base64url");
  return `${body}.${mac(secret, body)}`;
}

/** Devolve quem conectou se a assinatura confere e o prazo não venceu; senão, null. */
export function verifyState(secret: string, state: string, now = Date.now()): OAuthTarget | null {
  const [body, sig, extra] = state.split(".");
  if (!body || !sig || extra !== undefined) return null;
  const expected = Buffer.from(mac(secret, body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
      u?: unknown;
      o?: unknown;
      e?: unknown;
    };
    if (typeof p.u !== "string" || typeof p.o !== "string" || typeof p.e !== "number") return null;
    if (p.e < now) return null;
    return { userId: p.u, orgId: p.o };
  } catch {
    return null;
  }
}
