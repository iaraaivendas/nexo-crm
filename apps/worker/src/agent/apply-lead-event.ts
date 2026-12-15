import * as schema from "@nexo/db";
import { type Db, type DealHandoff, withOrg, withSuperadmin } from "@nexo/db";
import {
  type AgentLeadEvent,
  AgentLeadEventSchema,
  normalizePhone,
  type RealtimeEvent,
} from "@nexo/shared";
import { and, desc, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { Publish } from "../evolution/types.ts";
import { isTransientDbError } from "../lib/transient-error.ts";

type Tx = schema.Tx;
type AgentRow = typeof schema.agents.$inferSelect;
type EventRow = typeof schema.webhookEvents.$inferSelect;

/** Campos do evento que viram campos do card (o `fieldMap` do agente pode renomear). */
const EVENT_FIELDS = [
  "procedimento",
  "unidade",
  "temperatura",
  "origem",
  "campanha",
  "pre_reserva",
  "opt_in_followup",
  "status_funil",
] as const;

function cardFields(agent: AgentRow, ev: AgentLeadEvent): Record<string, unknown> {
  const source: Record<string, unknown> = { ...(ev.campos ?? {}) };
  for (const key of EVENT_FIELDS) {
    const value = ev[key];
    if (value !== undefined && value !== null) source[key] = value;
  }
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) fields[agent.fieldMap[key] ?? key] = value;
  if (ev.pre_reserva) fields.pre_reserva = ev.pre_reserva;
  return fields;
}

function nextHandoff(previous: DealHandoff | null, ev: AgentLeadEvent): DealHandoff | null {
  if (!ev.em_handoff) return null;
  return {
    ativo: true,
    tipo: ev.handoff?.tipo ?? null,
    motivo: ev.handoff?.motivo ?? null,
    destino: ev.handoff?.destino ?? null,
    desde: previous?.ativo ? previous.desde : ev.atualizado_em,
  };
}

/** Mesmo `event_id` do mesmo agente já aplicado com sucesso? */
async function alreadyApplied(tx: Tx, event: EventRow, agentId: string, eventIdText: string) {
  const w = schema.webhookEvents;
  const [dup] = await tx
    .select({ id: w.id })
    .from(w)
    .where(
      and(
        eq(w.agentId, agentId),
        sql`${w.payload}->>'event_id' = ${eventIdText}`,
        isNotNull(w.processedAt),
        isNull(w.error),
        ne(w.id, event.id),
      ),
    )
    .limit(1);
  return Boolean(dup);
}

/**
 * Aplica um evento de lead. Devolve a mensagem de erro de negócio (o evento fica
 * na lista de reprocessamento) ou `null` quando aplicou ou ignorou de propósito.
 */
async function apply(tx: Tx, event: EventRow, outbox: RealtimeEvent[]): Promise<string | null> {
  const parsed = AgentLeadEventSchema.safeParse(event.payload);
  if (!parsed.success) return "payload inválido";
  const ev = parsed.data;
  const [agent] = await tx
    .select()
    .from(schema.agents)
    .where(eq(schema.agents.id, event.agentId ?? ""));
  if (!agent) return "agente não encontrado";
  if (await alreadyApplied(tx, event, agent.id, ev.event_id)) return null;

  const phone = normalizePhone(ev.telefone);
  if (!phone) return "telefone inválido";
  if (!agent.pipelineId) return "agente sem funil";
  const stageKey = agent.stageMap[ev.status_funil];
  if (!stageKey) return `status sem etapa mapeada: ${ev.status_funil}`;
  const [stage] = await tx
    .select()
    .from(schema.stages)
    .where(and(eq(schema.stages.pipelineId, agent.pipelineId), eq(schema.stages.key, stageKey)));
  if (!stage) return `etapa "${stageKey}" não existe no funil do agente`;
  const [pipeline] = await tx
    .select()
    .from(schema.pipelines)
    .where(eq(schema.pipelines.id, agent.pipelineId));
  if (!pipeline) return "agente sem funil";

  const orgId = event.organizationId;
  const at = new Date(ev.atualizado_em);
  // Contato e card novos levam a data do evento: a carga inicial não conta como "novo" hoje.
  const createdAt = new Date(Math.min(at.getTime(), Date.now()));
  const findContact = () =>
    tx.select().from(schema.contacts).where(eq(schema.contacts.phone, phone));
  let [contact] = await findContact();
  let created = false;
  if (!contact) {
    [contact] = await tx
      .insert(schema.contacts)
      .values({ organizationId: orgId, name: ev.nome || phone, phone, origin: "agent", createdAt })
      .onConflictDoNothing()
      .returning();
    created = Boolean(contact);
    // A fila da Evolution gravou o mesmo telefone agora há pouco: usa o contato dela.
    if (!contact) [contact] = await findContact();
  }
  if (contact && !created && ev.nome && contact.name === contact.phone) {
    [contact] = await tx
      .update(schema.contacts)
      .set({ name: ev.nome })
      .where(eq(schema.contacts.id, contact.id))
      .returning();
  }
  if (!contact) throw new Error("falha ao gravar o contato");

  const cv = schema.conversations;
  const [conversation] = await tx
    .select({ id: cv.id })
    .from(cv)
    .where(eq(cv.contactId, contact.id))
    .orderBy(sql`${cv.lastMessageAt} desc nulls last`, desc(cv.createdAt))
    .limit(1);

  const d = schema.deals;
  const [current] = await tx
    .select()
    .from(d)
    .where(and(eq(d.contactId, contact.id), eq(d.pipelineId, pipeline.id)))
    .orderBy(desc(d.createdAt))
    .limit(1);
  // Não regride: evento mais velho que o último aplicado fica de fora. Com o mesmo horário,
  // só o próprio último evento (reenvio) é ignorado; outro evento do mesmo instante vale
  // (ex.: a passagem de bastão gravada no mesmo segundo da mudança de etapa).
  if (current?.agentUpdatedAt) {
    const last = current.agentUpdatedAt.getTime();
    if (at.getTime() < last) return null;
    if (at.getTime() === last && current.lastAgentEventId === ev.event_id) return null;
  }

  const author = `agent:${agent.id}`;
  const handoff = nextHandoff(current?.handoff ?? null, ev);
  const fields = { ...(current?.fields ?? {}), ...cardFields(agent, ev) };
  const closedAt = stage.kind === "open" ? null : at;
  const note = `${agent.name} moveu para ${stage.name}`;
  let deal: typeof d.$inferSelect | undefined;

  if (!current) {
    [deal] = await tx
      .insert(d)
      .values({
        organizationId: orgId,
        pipelineId: pipeline.id,
        stageId: stage.id,
        contactId: contact.id,
        conversationId: conversation?.id ?? null,
        title: contact.name,
        origin: "agent",
        createdAt,
        fields,
        handoff,
        closedAt,
        agentUpdatedAt: at,
        lastAgentEventId: ev.event_id,
      })
      .returning();
    if (!deal) throw new Error("falha ao criar o card");
    await schema.recordStageEvent(tx, {
      organizationId: orgId,
      contactId: contact.id,
      dealId: deal.id,
      author,
      pipelineName: pipeline.name,
      from: null,
      to: { id: stage.id, name: stage.name, color: stage.color },
      note,
    });
    outbox.push({
      type: "deal.moved",
      dealId: deal.id,
      pipelineId: pipeline.id,
      stageId: stage.id,
    });
  } else {
    const moving = current.stageId !== stage.id;
    [deal] = await tx
      .update(d)
      .set({
        fields,
        handoff,
        agentUpdatedAt: at,
        lastAgentEventId: ev.event_id,
        conversationId: current.conversationId ?? conversation?.id ?? null,
        ...(moving && { stageId: stage.id, enteredStageAt: new Date(), closedAt }),
      })
      .where(eq(d.id, current.id))
      .returning();
    if (!deal) throw new Error("falha ao atualizar o card");
    if (moving) {
      const [from] = await tx
        .select()
        .from(schema.stages)
        .where(eq(schema.stages.id, current.stageId));
      await schema.recordStageEvent(tx, {
        organizationId: orgId,
        contactId: contact.id,
        dealId: deal.id,
        author,
        pipelineName: pipeline.name,
        from: from ? { id: from.id, name: from.name, color: from.color } : null,
        to: { id: stage.id, name: stage.name, color: stage.color },
        note,
      });
    }
    outbox.push({
      type: "deal.moved",
      dealId: deal.id,
      pipelineId: pipeline.id,
      stageId: stage.id,
    });
  }

  if (handoff && !current?.handoff?.ativo) {
    await tx.insert(schema.timelineEvents).values({
      organizationId: orgId,
      contactId: contact.id,
      dealId: deal.id,
      type: "handoff",
      author,
      occurredAt: at,
      data: {
        active: true,
        to: handoff.destino,
        reason: handoff.motivo,
        preReserva: ev.pre_reserva ?? null,
      },
    });
    outbox.push({
      type: "handoff.started",
      contactId: contact.id,
      conversationId: deal.conversationId ?? null,
    });
  }

  // A IA conduz enquanto o card está numa etapa aberta do funil dela e sem handoff, a não
  // ser que alguém da equipe tenha assumido a conversa ("Assumir conversa" → ai_paused).
  if (deal.conversationId) {
    await tx
      .update(cv)
      .set({ aiHandling: !handoff && stage.kind === "open" ? sql`not ${cv.aiPaused}` : false })
      .where(eq(cv.id, deal.conversationId));
    outbox.push({ type: "conversation.updated", conversationId: deal.conversationId });
  }
  return null;
}

/**
 * Processa um evento `agent_api`. Falha vira `error` no evento e no agente; só a falha
 * passageira do banco é relançada, para a fila tentar de novo (sucesso depois limpa o erro).
 */
export async function applyAgentLeadEvent(
  deps: { db: Db; publish: Publish },
  eventId: string,
): Promise<void> {
  const [event] = await withSuperadmin(deps.db, (tx) =>
    tx.select().from(schema.webhookEvents).where(eq(schema.webhookEvents.id, eventId)).limit(1),
  );
  // Já processado: a fila e a varredura (maintenance/sweep.ts) podem entregar o mesmo evento.
  if (event?.source !== "agent_api" || !event.agentId || event.processedAt) return;
  const agentId = event.agentId;
  const w = schema.webhookEvents;
  const outbox: RealtimeEvent[] = [];

  const finish = (tx: Tx, error: string | null, processed: boolean) =>
    Promise.all([
      tx
        .update(w)
        .set({
          error,
          ...(processed && { processedAt: new Date() }),
          attempts: sql`${w.attempts} + 1`,
        })
        .where(eq(w.id, event.id)),
      tx
        .update(schema.agents)
        .set({ lastEventAt: new Date(), lastError: error })
        .where(eq(schema.agents.id, agentId)),
    ]);

  try {
    await withOrg(deps.db, event.organizationId, async (tx) => {
      const error = await apply(tx, event, outbox);
      if (error) outbox.length = 0;
      await finish(tx, error, error === null);
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await withOrg(deps.db, event.organizationId, (tx) => finish(tx, message.slice(0, 4000), false));
    if (isTransientDbError(error)) throw error;
    return;
  }

  try {
    for (const e of outbox) await deps.publish(event.organizationId, e);
  } catch (error) {
    console.error(`[worker] evento de agente ${event.id} aplicado, mas falhou ao avisar`, error);
  }
}
