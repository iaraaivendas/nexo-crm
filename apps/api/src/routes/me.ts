import type { FastifyPluginAsync } from "fastify";
import { loadOrgContext, requireUser } from "../plugins/auth.ts";

export const meRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/me", { preHandler: requireUser }, async (request) => {
    const user = request.user;
    if (!user) throw new Error("unreachable");
    const ctx = await loadOrgContext(app.db, user, request.session?.activeOrganizationId ?? null);
    return {
      user,
      organization: ctx?.org ?? null,
      membership: ctx ? { role: ctx.role } : null,
      impersonating: Boolean(request.session?.impersonatedBy),
    };
  });
};
