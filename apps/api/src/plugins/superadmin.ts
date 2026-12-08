import type { FastifyReply, FastifyRequest } from "fastify";

/** preHandler: só o superadmin da plataforma, e só com o segundo fator ligado. */
export async function requireSuperadmin(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) return reply.code(401).send({ error: "unauthorized" });
  if (request.user.role !== "superadmin") return reply.code(403).send({ error: "forbidden" });
  if (!request.user.twoFactorEnabled) {
    return reply.code(403).send({ error: "two_factor_required" });
  }
}
