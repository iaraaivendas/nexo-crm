import type { FastifyPluginAsync } from "fastify";
import { presentAgents } from "../../agents/present.ts";
import { orgTx, requireOrg, requireRole } from "../../plugins/org-context.ts";

/** Configurações › Agentes: leitura para o admin (criação é do superadmin). */
export const orgAgentRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);
  app.get("/api/org/agents", { preHandler: requireRole("admin") }, (request) =>
    orgTx(request, (tx) => presentAgents(tx, request.org.id)),
  );
};
