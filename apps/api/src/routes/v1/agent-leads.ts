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
import { createFixedWindow } from "../../plugins/rate-limit.ts";

const LEADS_PATH = "/api/v1/agent/leads";
/**
 * Eventos por minuto por agente. Uma chave vazada não enche a fila que todos os clientes
 * dividem; a Ana manda um evento por mensagem, bem abaixo disso.
 */
export const AGENT_EVENTS_PER_MINUTE = 120;
/** Evento recusado na entrada (403/422): fica registrado para a Saúde, nunca é reprocessado. */
export const AGENT_REJECTED_EVENT = "lead.rejected";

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

  const perAgent = createFixedWindow({ max: AGENT_EVENTS_PER_MINUTE, windowMs: 60_000 });

  app.post(LEADS_PATH, { bodyLimit: 256 * 1024 }, async (request, reply) => {
    const header = request.headers.authorization ?? "";
    const plain = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const auth = plain ? await authenticateApiKey(app.db, plain) : null;
    // Sem chave válida não há organização a quem atribuir o evento: só o log.
    if (!auth) throw new HttpError(401, { error: "unauthorized" });

    // Acima do limite, nada é gravado (nem a recusa): é o que segura uma enxurrada.
    const { limited, retryAfter } = perAgent(auth.agentId);
    if (limited) {
      request.log.warn({ agentId: auth.agentId }, "agente acima do limite de eventos por minuto");
      return reply
        .code(429)
        .header("retry-after", String(retryAfter))
        .send({ error: "rate_limited", retryAfter });
    }

    /** Grava a recusa (SPEC F6: "fica registrado") e marca o agente, depois devolve o erro. */
    const reject = async (error: string, thrown: Error): Promise<never> => {
      request.log.warn({ agentId: auth.agentId, error }, "evento de agente recusado");
      await schema.withOrg(app.db, auth.orgId, async (tx) => {
        await tx.insert(schema.webhookEvents).values({
          organizationId: auth.orgId,
          source: "agent_api",
          agentId: auth.agentId,
          event: AGENT_REJECTED_EVENT,
          payload: (request.body ?? {}) as object,
          error,
          processedAt: new Date(),
        });
        await tx
          .update(schema.agents)
          .set({ lastError: error })
          .where(eq(schema.agents.id, auth.agentId));
      });
      throw thrown;
    };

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
    if (!agent || !org) throw Forbidden("agent_inactive");
    if (!agent.active) await reject("agent_inactive", Forbidden("agent_inactive"));
    const limits = resolveLimits(org.plan as Plan, org.overrides as Partial<PlanLimits> | null);
    if (!allows(limits, "agentApi", true)) {
      await reject(
        "plan_limit: agentApi",
        new PlanLimitError("agentApi", requiredPlanFor("agentApi", true)),
      );
    }

    const parsed = AgentLeadEventSchema.safeParse(request.body);
    if (!parsed.success) {
      const summary = parsed.error.issues
        .map((i) => `${i.path.map(String).join(".") || "corpo"}: ${i.message}`)
        .join("; ");
      return reject(`validation: ${summary}`.slice(0, 1000), parsed.error);
    }
    const event = parsed.data;
    const [row] = await schema.withOrg(app.db, auth.orgId, (tx) =>
      tx
        .insert(schema.webhookEvents)
        .values({
          organizationId: auth.orgId,
          source: "agent_api",
          agentId: auth.agentId,
          event: "lead.upsert",
          // Só o evento validado (campos conhecidos, `campos` com valores simples).
          payload: event,
        })
        .returning({ id: schema.webhookEvents.id }),
    );
    if (row && app.queues) {
      await app.queues.agentEvents.add("event", { eventId: row.id }, { jobId: row.id });
    }
    return reply.code(202).send({ received: true, event_id: event.event_id });
  });
};
