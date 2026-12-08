import type { FastifyReply, FastifyRequest } from "fastify";

/**
 * Contador em janela fixa, em memória (a v1 roda uma instância da API). Cada chamada conta um
 * pedido da chave e diz se passou do limite e em quantos segundos a janela reabre.
 */
export function createFixedWindow(opts: { max: number; windowMs: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (key: string): { limited: boolean; retryAfter: number } => {
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + opts.windowMs };
      hits.set(key, entry);
    }
    entry.count++;
    if (hits.size > 10_000) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }
    return {
      limited: entry.count > opts.max,
      retryAfter: Math.ceil((entry.resetAt - now) / 1000),
    };
  };
}

/** Limite por usuário: devolve 429 `{ error: "rate_limited", retryAfter }`. */
export function perUserRateLimit(opts: { max: number; windowMs: number }) {
  const hit = createFixedWindow(opts);
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const key = request.user?.id;
    if (!key) return;
    const { limited, retryAfter } = hit(key);
    if (limited) {
      return reply
        .code(429)
        .header("retry-after", String(retryAfter))
        .send({ error: "rate_limited", retryAfter });
    }
  };
}
