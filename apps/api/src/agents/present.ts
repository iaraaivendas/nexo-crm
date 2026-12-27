import type { Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import { asc, eq, inArray } from "drizzle-orm";

/**
 * `Agent[]` do contrato, com as chaves (nunca o texto puro). O endereço do webhook do n8n só
 * vai para o superadmin; o segredo nunca sai daqui, nem cifrado.
 */
export async function presentAgents(
  tx: Tx,
  organizationId: string,
  { withWebhookUrl = false }: { withWebhookUrl?: boolean } = {},
) {
  const a = schema.agents;
  const rows = await tx
    .select({ agent: a, pipelineName: schema.pipelines.name })
    .from(a)
    .leftJoin(schema.pipelines, eq(schema.pipelines.id, a.pipelineId))
    .where(eq(a.organizationId, organizationId))
    .orderBy(asc(a.createdAt));
  if (rows.length === 0) return [];
  const keys = await tx
    .select()
    .from(schema.apiKeys)
    .where(
      inArray(
        schema.apiKeys.agentId,
        rows.map((r) => r.agent.id),
      ),
    )
    .orderBy(asc(schema.apiKeys.createdAt));
  return rows.map(({ agent, pipelineName }) => ({
    id: agent.id,
    name: agent.name,
    pipeline: agent.pipelineId ? { id: agent.pipelineId, name: pipelineName ?? "" } : null,
    stageMap: agent.stageMap,
    fieldMap: agent.fieldMap,
    active: agent.active,
    lastEventAt: agent.lastEventAt?.toISOString() ?? null,
    lastError: agent.lastError,
    webhook: {
      url: withWebhookUrl ? agent.webhookUrl : null,
      secretSet: agent.webhookSecretEncrypted !== null,
      ready: agent.active && agent.webhookUrl !== null && agent.webhookSecretEncrypted !== null,
    },
    keys: keys
      .filter((k) => k.agentId === agent.id)
      .map((k) => ({
        id: k.id,
        prefix: k.prefix,
        createdAt: k.createdAt.toISOString(),
        lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
        revokedAt: k.revokedAt?.toISOString() ?? null,
      })),
  }));
}

export type AgentView = Awaited<ReturnType<typeof presentAgents>>[number];
