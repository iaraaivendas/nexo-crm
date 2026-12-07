import type { FastifyReply, FastifyRequest } from "fastify";

/**
 * Limite por usuário em janela fixa, em memória (a v1 roda uma instância da API).
 * Devolve 429 `{ error: "rate_limited", retryAfter }`.
 */
export function perUserRateLimit(opts: { max: number; windowMs: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const key = request.user?.id;
    if (!key) return;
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
    if (entry.count > opts.max) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      return reply
        .code(429)
        .header("retry-after", String(retryAfter))
        .send({ error: "rate_limited", retryAfter });
    }
  };
}
