import { randomBytes } from "node:crypto";
import * as schema from "@nexo/db";
import {
  type Plan,
  type PlanLimits,
  postAgentWebhook,
  resolveLimits,
  testPayload,
} from "@nexo/shared";
import { and, eq, isNull } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { presentAgents } from "../../agents/present.ts";
import { generateApiKey } from "../../lib/api-keys.ts";
import { audit } from "../../lib/audit.ts";
import { Conflict, Invalid, NotFound } from "../../lib/errors.ts";
import { assertPlanLimit } from "../../lib/plan-guard.ts";
import { requireSuperadmin } from "../../plugins/superadmin.ts";

/** Mapa padrão da Ana: status_funil → chave da etapa RA-15. */
export const ANA_STAGE_MAP: Record<string, string> = {
  novo: "novo",
  informado: "informado",
  qualificado: "qualificado",
  pre_reservado: "pre_reservado",
  confirmado: "confirmado",
  pos_atendimento: "pos_atendimento",
  no_show: "no_show",
  inativo: "inativo",
};

const orgParams = z.object({ id: z.string().min(1) });
const agentParams = orgParams.extend({ agentId: z.uuid() });
const keyParams = agentParams.extend({ keyId: z.uuid() });
const map = z.record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(60));
const createBody = z.object({
  name: z.string().trim().min(1).max(80),
  pipelineId: z.uuid(),
  stageMap: map.optional(),
  fieldMap: map.optional(),
});
/** Webhook do n8n: só https e sem usuário/senha no endereço (o segredo vai no cabeçalho). */
const webhookUrl = z
  .string()
  .trim()
  .max(500)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  }, "Use um endereço https, sem usuário e senha");
const patchBody = z.object({
  webhookUrl: webhookUrl.nullable().optional(),
  name: z.string().trim().min(1).max(80).optional(),
  pipelineId: z.uuid().optional(),
  stageMap: map.optional(),
  fieldMap: map.optional(),
  active: z.boolean().optional(),
});

export const superadminAgentRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireSuperadmin);
  const db = app.db;

  async function loadOrg(request: FastifyRequest) {
    const { id } = orgParams.parse(request.params);
    const [org] = await db.select().from(schema.organization).where(eq(schema.organization.id, id));
    if (!org) throw NotFound();
    return {
      id: org.id,
      limits: resolveLimits(org.plan as Plan, org.limitOverrides as Partial<PlanLimits> | null),
    };
  }

  /** Funil da org e o mapa apontando só para etapas que existem nele. */
  async function checkTarget(
    tx: schema.Tx,
    orgId: string,
    pipelineId: string,
    stageMap: Record<string, string>,
  ) {
    const [pipeline] = await tx
      .select({ id: schema.pipelines.id })
      .from(schema.pipelines)
      .where(and(eq(schema.pipelines.id, pipelineId), eq(schema.pipelines.organizationId, orgId)));
    if (!pipeline) throw Invalid(["pipelineId"], "Funil de outra organização");
    const stages = await tx
      .select({ key: schema.stages.key })
      .from(schema.stages)
      .where(eq(schema.stages.pipelineId, pipelineId));
    const keys = new Set(stages.map((s) => s.key));
    for (const [status, key] of Object.entries(stageMap)) {
      if (!keys.has(key)) throw Invalid(["stageMap", status], `Etapa "${key}" não existe no funil`);
    }
  }

  async function loadAgent(tx: schema.Tx, orgId: string, agentId: string) {
    const [agent] = await tx
      .select()
      .from(schema.agents)
      .where(and(eq(schema.agents.id, agentId), eq(schema.agents.organizationId, orgId)));
    if (!agent) throw NotFound();
    return agent;
  }

  const agentView = async (tx: schema.Tx, orgId: string, agentId: string) =>
    (await presentAgents(tx, orgId, { withWebhookUrl: true })).find((a) => a.id === agentId);

  app.get("/api/superadmin/organizations/:id/agents", async (request) => {
    const org = await loadOrg(request);
    return schema.withSuperadmin(db, (tx) => presentAgents(tx, org.id, { withWebhookUrl: true }));
  });

  app.post("/api/superadmin/organizations/:id/agents", async (request, reply) => {
    const org = await loadOrg(request);
    const body = createBody.parse(request.body);
    assertPlanLimit(org, "agentApi", true);
    const stageMap = body.stageMap ?? ANA_STAGE_MAP;
    const view = await schema.withSuperadmin(db, async (tx) => {
      await checkTarget(tx, org.id, body.pipelineId, stageMap);
      const [agent] = await tx
        .insert(schema.agents)
        .values({
          organizationId: org.id,
          name: body.name,
          pipelineId: body.pipelineId,
          stageMap,
          fieldMap: body.fieldMap ?? {},
        })
        .returning();
      if (!agent) throw new Error("falha ao criar o agente");
      await audit(tx, {
        actorUserId: request.user?.id ?? "",
        action: "create_agent",
        organizationId: org.id,
        data: { agentId: agent.id, name: agent.name },
      });
      return agentView(tx, org.id, agent.id);
    });
    return reply.code(201).send(view);
  });

  app.patch("/api/superadmin/organizations/:id/agents/:agentId", async (request) => {
    const org = await loadOrg(request);
    const { agentId } = agentParams.parse(request.params);
    const body = patchBody.parse(request.body);
    return schema.withSuperadmin(db, async (tx) => {
      const agent = await loadAgent(tx, org.id, agentId);
      if (body.active === true) assertPlanLimit(org, "agentApi", true);
      const pipelineId = body.pipelineId ?? agent.pipelineId;
      if (body.pipelineId || body.stageMap) {
        if (!pipelineId) throw Invalid(["pipelineId"], "Escolha o funil do agente");
        await checkTarget(tx, org.id, pipelineId, body.stageMap ?? agent.stageMap);
      }
      await tx
        .update(schema.agents)
        .set({
          ...(body.name !== undefined && { name: body.name }),
          ...(body.pipelineId !== undefined && { pipelineId: body.pipelineId }),
          ...(body.stageMap !== undefined && { stageMap: body.stageMap }),
          ...(body.fieldMap !== undefined && { fieldMap: body.fieldMap }),
          ...(body.active !== undefined && { active: body.active }),
          ...(body.webhookUrl !== undefined && { webhookUrl: body.webhookUrl }),
        })
        .where(eq(schema.agents.id, agent.id));
      await audit(tx, {
        actorUserId: request.user?.id ?? "",
        action: "update_agent",
        organizationId: org.id,
        data: { agentId: agent.id, fields: Object.keys(body) },
      });
      return agentView(tx, org.id, agent.id);
    });
  });

  /**
   * Gera o segredo que o n8n confere no cabeçalho `Authorization: Bearer …`. Sai só nesta
   * resposta; fica cifrado (AES-256-GCM). Gerar de novo troca o anterior na hora.
   */
  app.post(
    "/api/superadmin/organizations/:id/agents/:agentId/webhook-secret",
    async (request, reply) => {
      const org = await loadOrg(request);
      const { agentId } = agentParams.parse(request.params);
      assertPlanLimit(org, "agentApi", true);
      const secret = `nexo_wh_${randomBytes(32).toString("base64url")}`;
      await schema.withSuperadmin(db, async (tx) => {
        const agent = await loadAgent(tx, org.id, agentId);
        await tx
          .update(schema.agents)
          .set({ webhookSecretEncrypted: app.cipher.encrypt(secret) })
          .where(eq(schema.agents.id, agent.id));
        await audit(tx, {
          actorUserId: request.user?.id ?? "",
          action: "rotate_agent_webhook_secret",
          organizationId: org.id,
          data: { agentId: agent.id },
        });
      });
      return reply.code(201).header("cache-control", "no-store").send({ secret });
    },
  );

  /** "Testar ligação": evento `teste`, sem telefone; o n8n responde sem mexer em contato. */
  app.post("/api/superadmin/organizations/:id/agents/:agentId/webhook-test", async (request) => {
    const org = await loadOrg(request);
    const { agentId } = agentParams.parse(request.params);
    const agent = await schema.withSuperadmin(db, (tx) => loadAgent(tx, org.id, agentId));
    if (!agent.webhookUrl || !agent.webhookSecretEncrypted) {
      throw Conflict("webhook_not_configured");
    }
    let secret: string;
    try {
      secret = app.cipher.decrypt(agent.webhookSecretEncrypted);
    } catch {
      return { ok: false, error: "O segredo do webhook não pôde ser lido. Gere outro." };
    }
    return postAgentWebhook({ url: agent.webhookUrl, secret, payload: testPayload() });
  });

  app.post("/api/superadmin/organizations/:id/agents/:agentId/keys", async (request, reply) => {
    const org = await loadOrg(request);
    const { agentId } = agentParams.parse(request.params);
    assertPlanLimit(org, "agentApi", true);
    const key = generateApiKey();
    const row = await schema.withSuperadmin(db, async (tx) => {
      const agent = await loadAgent(tx, org.id, agentId);
      const [created] = await tx
        .insert(schema.apiKeys)
        .values({ organizationId: org.id, agentId: agent.id, prefix: key.prefix, hash: key.hash })
        .returning({ id: schema.apiKeys.id });
      if (!created) throw new Error("falha ao criar a chave");
      await audit(tx, {
        actorUserId: request.user?.id ?? "",
        action: "create_api_key",
        organizationId: org.id,
        data: { agentId: agent.id, keyId: created.id, prefix: key.prefix },
      });
      return created;
    });
    return reply.code(201).send({ id: row.id, prefix: key.prefix, plain: key.plain });
  });

  app.delete(
    "/api/superadmin/organizations/:id/agents/:agentId/keys/:keyId",
    async (request, reply) => {
      const org = await loadOrg(request);
      const { agentId, keyId } = keyParams.parse(request.params);
      await schema.withSuperadmin(db, async (tx) => {
        const k = schema.apiKeys;
        const [key] = await tx
          .select({ id: k.id })
          .from(k)
          .where(and(eq(k.id, keyId), eq(k.agentId, agentId), eq(k.organizationId, org.id)));
        if (!key) throw NotFound();
        await tx
          .update(k)
          .set({ revokedAt: new Date() })
          .where(and(eq(k.id, key.id), isNull(k.revokedAt)));
        await audit(tx, {
          actorUserId: request.user?.id ?? "",
          action: "revoke_api_key",
          organizationId: org.id,
          data: { agentId, keyId },
        });
      });
      return reply.code(204).send();
    },
  );
};
