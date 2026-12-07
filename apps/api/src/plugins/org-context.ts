import { type Tx, withOrg } from "@nexo/db";
import type { FastifyReply, FastifyRequest } from "fastify";
import { Forbidden } from "../lib/errors.ts";
import { loadOrgContext, type OrgContext, type OrgRole } from "./auth.ts";

declare module "fastify" {
  interface FastifyRequest {
    org: OrgContext;
    membership: { role: OrgRole };
  }
}

/** preHandler: exige sessão e organização ativa; carrega `request.org` e `request.membership`. */
export async function requireOrg(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) return reply.code(401).send({ error: "unauthorized" });
  const ctx = await loadOrgContext(
    request.server.db,
    request.user,
    request.session?.activeOrganizationId ?? null,
  );
  if (!ctx) return reply.code(403).send({ error: "no_organization" });
  request.org = ctx.org;
  request.membership = { role: ctx.role };
}

/** preHandler: exige o papel `admin` na organização (superadmin sempre passa). */
export function requireRole(role: "admin") {
  return async (request: FastifyRequest) => {
    if (request.user?.role === "superadmin") return;
    if (request.membership?.role !== role) throw Forbidden();
  };
}

/** Transação com RLS da organização da requisição. */
export function orgTx<T>(request: FastifyRequest, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withOrg(request.server.db, request.org.id, fn);
}
