import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import * as schema from "./schema/index.ts";
import type { StageKind } from "./schema/pipelines.ts";
import type { Tx } from "./with-org.ts";

export interface StageSeed {
  key: string;
  name: string;
  color: string;
  order: number;
  kind: StageKind;
  isInitial: boolean;
}

/** Todo funil novo nasce com Novo (inicial), Ganho e Perdido. */
export const NEW_PIPELINE_STAGES: StageSeed[] = [
  { key: "novo", name: "Novo", color: "#9FB1B1", order: 0, kind: "open", isInitial: true },
  { key: "ganho", name: "Ganho", color: "#0E6E63", order: 1, kind: "won", isInitial: false },
  { key: "perdido", name: "Perdido", color: "#B9C6C4", order: 2, kind: "lost", isInitial: false },
];

export async function createPipeline(
  tx: Tx,
  organizationId: string,
  input: { name: string; isDefault?: boolean; autoCreateDeals?: boolean },
  stages: StageSeed[] = NEW_PIPELINE_STAGES,
) {
  if (input.isDefault) {
    await tx
      .update(schema.pipelines)
      .set({ isDefault: false })
      .where(
        and(
          eq(schema.pipelines.organizationId, organizationId),
          eq(schema.pipelines.isDefault, true),
        ),
      );
  }
  const [pipeline] = await tx
    .insert(schema.pipelines)
    .values({
      organizationId,
      name: input.name,
      isDefault: input.isDefault ?? false,
      autoCreateDeals: input.autoCreateDeals ?? false,
    })
    .returning();
  if (!pipeline) throw new Error("falha ao criar o funil");
  await tx
    .insert(schema.stages)
    .values(stages.map((s) => ({ ...s, organizationId, pipelineId: pipeline.id })));
  return pipeline;
}

/**
 * Funis ativos além do limite do plano ficam só leitura. Ficam editáveis o padrão
 * e, depois dele, os mais antigos; `limit` nulo = sem limite.
 */
export async function readOnlyPipelineIds(
  tx: Tx,
  organizationId: string,
  limit: number | null,
): Promise<Set<string>> {
  if (limit === null) return new Set();
  const p = schema.pipelines;
  const active = await tx
    .select({ id: p.id })
    .from(p)
    .where(and(eq(p.organizationId, organizationId), isNull(p.archivedAt)))
    .orderBy(desc(p.isDefault), asc(p.createdAt), asc(p.id));
  return new Set(active.slice(limit).map((r) => r.id));
}

export interface StageRef {
  id: string;
  name: string;
  color: string;
}

/** Linha do tempo `etapa`: entrada do card numa etapa (de outra, ou ao nascer). */
export async function recordStageEvent(
  tx: Tx,
  input: {
    organizationId: string;
    contactId: string;
    dealId: string;
    author: string;
    pipelineName: string;
    from: StageRef | null;
    to: StageRef;
    fromPipelineName?: string | null;
    note?: string | null;
  },
) {
  await tx.insert(schema.timelineEvents).values({
    organizationId: input.organizationId,
    contactId: input.contactId,
    dealId: input.dealId,
    type: "etapa",
    author: input.author,
    data: {
      pipelineName: input.pipelineName,
      from: input.from && { name: input.from.name, color: input.from.color },
      to: { name: input.to.name, color: input.to.color },
      // Ids das etapas: o funil do painel conta entradas e saídas por eles.
      fromStageId: input.from?.id ?? null,
      toStageId: input.to.id,
      fromPipelineName: input.fromPipelineName ?? null,
      note: input.note ?? null,
    },
  });
}

/** Etapa inicial do funil: a marcada, senão a primeira. */
export async function initialStage(tx: Tx, pipelineId: string) {
  const st = schema.stages;
  const [stage] = await tx
    .select()
    .from(st)
    .where(eq(st.pipelineId, pipelineId))
    .orderBy(desc(st.isInitial), asc(st.order))
    .limit(1);
  return stage ?? null;
}

/**
 * Card automático: contato sem nenhum card escreve e o funil padrão tem "criar
 * card automaticamente" ligado → card na etapa inicial, ligado ao contato e à conversa.
 */
export async function ensureAutoDeal(
  tx: Tx,
  organizationId: string,
  contactId: string,
  conversationId: string,
) {
  const p = schema.pipelines;
  const [pipeline] = await tx
    .select()
    .from(p)
    .where(
      and(
        eq(p.organizationId, organizationId),
        eq(p.isDefault, true),
        eq(p.autoCreateDeals, true),
        isNull(p.archivedAt),
      ),
    )
    .limit(1);
  if (!pipeline) return null;

  const [existing] = await tx
    .select({ id: schema.deals.id })
    .from(schema.deals)
    .where(eq(schema.deals.contactId, contactId))
    .limit(1);
  if (existing) return null;

  const stage = await initialStage(tx, pipeline.id);
  const [contact] = await tx
    .select({ name: schema.contacts.name })
    .from(schema.contacts)
    .where(eq(schema.contacts.id, contactId));
  if (!stage || !contact) return null;

  const [deal] = await tx
    .insert(schema.deals)
    .values({
      organizationId,
      pipelineId: pipeline.id,
      stageId: stage.id,
      contactId,
      conversationId,
      title: contact.name,
      origin: "auto",
    })
    .returning();
  if (!deal) return null;
  await recordStageEvent(tx, {
    organizationId,
    contactId,
    dealId: deal.id,
    author: "system",
    pipelineName: pipeline.name,
    from: null,
    to: { id: stage.id, name: stage.name, color: stage.color },
  });
  return deal;
}

/** Card do agente mais recente de cada contato: campos, handoff e quando o agente mexeu. */
export async function agentStateByContact(tx: Tx, contactIds: string[]) {
  if (contactIds.length === 0) return new Map<string, AgentState>();
  const d = schema.deals;
  const rows = await tx
    .selectDistinctOn([d.contactId], {
      contactId: d.contactId,
      fields: d.fields,
      handoff: d.handoff,
      agentUpdatedAt: d.agentUpdatedAt,
    })
    .from(d)
    .where(and(inArray(d.contactId, contactIds), isNotNull(d.agentUpdatedAt)))
    .orderBy(d.contactId, desc(d.agentUpdatedAt));
  return new Map(
    rows.map(({ contactId, agentUpdatedAt, ...state }) => [
      contactId,
      { ...state, agentUpdatedAt: agentUpdatedAt as Date },
    ]),
  );
}

export interface AgentState {
  fields: Record<string, unknown>;
  handoff: schema.DealHandoff | null;
  agentUpdatedAt: Date;
}

export interface DealBadge {
  id: string;
  pipelineId: string;
  pipelineName: string;
  stageId: string;
  stageName: string;
  stageColor: string;
}

/** Card mais recente de cada contato, com etapa e funil (lista da caixa e ficha). */
export async function latestDealsByContact(
  tx: Tx,
  contactIds: string[],
): Promise<Map<string, DealBadge>> {
  if (contactIds.length === 0) return new Map();
  const d = schema.deals;
  const rows = await tx
    .selectDistinctOn([d.contactId], {
      contactId: d.contactId,
      id: d.id,
      pipelineId: d.pipelineId,
      pipelineName: schema.pipelines.name,
      stageId: d.stageId,
      stageName: schema.stages.name,
      stageColor: schema.stages.color,
    })
    .from(d)
    .innerJoin(schema.pipelines, eq(schema.pipelines.id, d.pipelineId))
    .innerJoin(schema.stages, eq(schema.stages.id, d.stageId))
    .where(inArray(d.contactId, contactIds))
    .orderBy(d.contactId, desc(d.createdAt), sql`${d.id} desc`);
  return new Map(rows.map(({ contactId, ...badge }) => [contactId, badge]));
}
