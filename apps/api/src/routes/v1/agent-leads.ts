import * as schema from "@nexo/db";
import {
  AgentLeadEventSchema,
  allows,
  type Plan,
  type PlanLimits,
  requiredPlanFor,
  resolveLimits,
} from "@nexo/shared";
import { eq } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { authenticateApiKey } from "../../lib/api-keys.ts";
import { Forbidden, HttpError, PlanLimitError } from "../../lib/errors.ts";

const LEADS_PATH = "/api/v1/agent/leads";

/** Documento OpenAPI da API de agentes, servido em `/api/docs`. */
function openApiDocument() {
  return {
    openapi: "3.1.0",
    info: { title: "Nexo CRM — API de agentes", version: "1.0.0" },
    components: {
      securitySchemes: { chave: { type: "http", scheme: "bearer" } },
      schemas: { AgentLeadEvent: z.toJSONSchema(AgentLeadEventSchema) },
    },
    security: [{ chave: [] }],
    paths: {
      [LEADS_PATH]: {
        post: {
          summary: "Envia o estado de um lead (cria ou atualiza o card do contato)",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/AgentLeadEvent" } },
            },
          },
          responses: {
            "202": { description: "Recebido; o card é atualizado em segundos" },
            "401": { description: "Chave ausente, inválida ou revogada" },
            "403": { description: "Agente inativo ou plano sem API de agentes" },
            "422": { description: "Corpo inválido; `issues` diz o quê" },
          },
        },
      },
    },
  };
}

export const agentLeadRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/docs", async () => openApiDocument());

  app.post(LEADS_PATH, { bodyLimit: 256 * 1024 }, async (request, reply) => {
    const header = request.headers.authorization ?? "";
    const plain = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const auth = plain ? await authenticateApiKey(app.db, plain) : null;
    if (!auth) throw new HttpError(401, { error: "unauthorized" });

    const { agent, org } = await schema.withSuperadmin(app.db, async (tx) => {
      const [agentRow] = await tx
        .select({ active: schema.agents.active })
        .from(schema.agents)
        .where(eq(schema.agents.id, auth.agentId));
      const [orgRow] = await tx
        .select({ plan: schema.organization.plan, overrides: schema.organization.limitOverrides })
        .from(schema.organization)
        .where(eq(schema.organization.id, auth.orgId));
      return { agent: agentRow, org: orgRow };
    });
    if (!agent?.active || !org) throw Forbidden("agent_inactive");
    const limits = resolveLimits(org.plan as Plan, org.overrides as Partial<PlanLimits> | null);
    if (!allows(limits, "agentApi", true)) {
      throw new PlanLimitError("agentApi", requiredPlanFor("agentApi", true));
    }

    const event = AgentLeadEventSchema.parse(request.body);
    const [row] = await schema.withOrg(app.db, auth.orgId, (tx) =>
      tx
        .insert(schema.webhookEvents)
        .values({
          organizationId: auth.orgId,
          source: "agent_api",
          agentId: auth.agentId,
          event: "lead.upsert",
          payload: request.body as object,
        })
        .returning({ id: schema.webhookEvents.id }),
    );
    if (row && app.queues) {
      await app.queues.agentEvents.add("event", { eventId: row.id }, { jobId: row.id });
    }
    return reply.code(202).send({ received: true, event_id: event.event_id });
  });
};
