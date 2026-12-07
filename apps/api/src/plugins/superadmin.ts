import type { FastifyReply, FastifyRequest } from "fastify";

/** preHandler: só o superadmin da plataforma. */
export async function requireSuperadmin(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) return reply.code(401).send({ error: "unauthorized" });
  if (request.user.role !== "superadmin") return reply.code(403).send({ error: "forbidden" });
}
