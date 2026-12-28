import type { Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import { and, desc, eq, inArray, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import { presentHandoff } from "../deals/present.ts";
import { hasLinkedAgent, presentNotice } from "./agent-link.ts";
import { authorNames, presentAuthor } from "./present.ts";

export type ConversationFilter =
  | "todas"
  | "minhas"
  | "nao_atribuidas"
  | "aguardando"
  | "resolvidas";

const cv = schema.conversations;
/** "Aguardando": o contato falou por último há mais de 15 min (SPEC F8), na Caixa e no Painel. */
export const AWAITING_MINUTES = 15;

/** A mesma regra do filtro e da contagem, para o chip "Aguardando" de cada conversa. */
function isAwaiting(c: { status: string; aiHandling: boolean; awaitingSince: Date | null }) {
  return (
    c.status === "aberta" &&
    !c.aiHandling &&
    c.awaitingSince !== null &&
    c.awaitingSince.getTime() <= Date.now() - AWAITING_MINUTES * 60_000
  );
}
const awaitingLongEnough = sql`${cv.awaitingSince} <= now() - make_interval(mins => ${AWAITING_MINUTES})`;
const LIST_LIMIT = 200;

/** Condição de cada aba da caixa. `todas` = abertas. */
export function filterCondition(filter: ConversationFilter, userId: string): SQL | undefined {
  const open = eq(cv.status, "aberta");
  switch (filter) {
    case "minhas":
      return and(open, eq(cv.assignedTo, userId));
    case "nao_atribuidas":
      return and(open, isNull(cv.assignedTo));
    case "aguardando":
      return and(open, isNotNull(cv.awaitingSince), eq(cv.aiHandling, false), awaitingLongEnough);
    case "resolvidas":
      return eq(cv.status, "resolvida");
    default:
      return open;
  }
}

/**
 * A Ana conduziria a conversa deste contato? Mesma regra do worker (apply-lead-event): o card
 * mais recente no funil de um agente está numa etapa aberta e sem bastão passado.
 */
export async function agentConducts(tx: Tx, contactId: string): Promise<boolean> {
  const d = schema.deals;
  const [deal] = await tx
    .select({ kind: schema.stages.kind, handoff: d.handoff })
    .from(d)
    .innerJoin(schema.stages, eq(schema.stages.id, d.stageId))
    .innerJoin(schema.agents, eq(schema.agents.pipelineId, d.pipelineId))
    .where(eq(d.contactId, contactId))
    .orderBy(desc(d.createdAt))
    .limit(1);
  return Boolean(deal && deal.kind === "open" && !deal.handoff?.ativo);
}

/** Busca por nome ou por dígitos do telefone (a partir de 3). */
export function searchCondition(q: string | undefined): SQL | undefined {
  const term = q?.trim();
  if (!term) return undefined;
  const digits = term.replace(/\D/g, "");
  const byName = sql`${schema.contacts.name} ilike ${`%${term.replace(/[%_\\]/g, "\\$&")}%`}`;
  return digits.length >= 3
    ? sql`(${byName} or ${schema.contacts.phone} like ${`%${digits}%`})`
    : byName;
}

/** Lista no formato `ConversationSummary` (ordem: última mensagem primeiro). */
export async function loadConversations(tx: Tx, where: SQL | undefined) {
  const rows = await tx
    .select({
      conversation: cv,
      contact: {
        id: schema.contacts.id,
        name: schema.contacts.name,
        phone: schema.contacts.phone,
        avatarUrl: schema.contacts.avatarUrl,
      },
      assignee: { id: schema.user.id, name: schema.user.name },
      connection: {
        id: schema.whatsappConnections.id,
        status: schema.whatsappConnections.status,
      },
    })
    .from(cv)
    .innerJoin(schema.contacts, eq(schema.contacts.id, cv.contactId))
    .leftJoin(schema.user, eq(schema.user.id, cv.assignedTo))
    .leftJoin(schema.whatsappConnections, eq(schema.whatsappConnections.id, cv.connectionId))
    .where(where)
    .orderBy(sql`${cv.lastMessageAt} desc nulls last`, desc(cv.createdAt))
    .limit(LIST_LIMIT);
  if (rows.length === 0) return [];

  const m = schema.messages;
  const last = await tx
    .selectDistinctOn([m.conversationId], {
      conversationId: m.conversationId,
      type: m.type,
      author: m.author,
    })
    .from(m)
    .where(
      inArray(
        m.conversationId,
        rows.map((r) => r.conversation.id),
      ),
    )
    .orderBy(m.conversationId, desc(m.sentAt));
  const lastBy = new Map(last.map((l) => [l.conversationId, l]));
  const names = await authorNames(
    tx,
    last.map((l) => l.author),
  );
  const contactIds = rows.map((r) => r.contact.id);
  const deals = await schema.latestDealsByContact(tx, contactIds);
  const agentState = await schema.agentStateByContact(tx, contactIds);
  const notices = await schema.agentNoticesByConversation(
    tx,
    rows.map((r) => r.conversation.id),
  );
  const agentLinked = await hasLinkedAgent(tx);

  return rows.map(({ conversation: c, contact, assignee, connection }) => {
    const lm = lastBy.get(c.id);
    return {
      id: c.id,
      contact: { ...contact, phone: contact.phone ?? "" },
      status: c.status,
      assignedTo: assignee?.id ? { id: assignee.id, name: assignee.name } : null,
      unread: c.unread,
      lastMessageAt: (c.lastMessageAt ?? c.createdAt).toISOString(),
      lastMessage: lm
        ? {
            text: c.lastMessagePreview ?? "",
            type: lm.type,
            author: presentAuthor(lm.author, names),
          }
        : null,
      aiHandling: c.aiHandling,
      /** alguém assumiu a conversa: a Ana fica pausada no contato até devolverem */
      aiPaused: c.aiPaused,
      /** há agente ligado ao n8n: o botão Assumir aparece mesmo sem o Nexo saber que a Ana conduz */
      agentLinked,
      /** o último aviso ao n8n desta conversa e se ele chegou */
      aiNotice: presentNotice(notices.get(c.id)),
      handoff: presentHandoff(agentState.get(contact.id)?.handoff),
      awaitingSince: isAwaiting(c) ? (c.awaitingSince?.toISOString() ?? null) : null,
      deal: dealBadge(deals.get(contact.id)),
      connection: connection?.id ? { id: connection.id, status: connection.status } : null,
    };
  });
}

function dealBadge(deal: schema.DealBadge | undefined) {
  if (!deal) return null;
  const { pipelineName: _name, ...badge } = deal;
  return badge;
}

export type ConversationView = Awaited<ReturnType<typeof loadConversations>>[number];

/** Resumo sem o campo `connection` (só o detalhe leva). */
export const toSummary = ({ connection: _c, ...summary }: ConversationView) => summary;

export async function conversationCounts(tx: Tx, userId: string) {
  const [row] = await tx
    .select({
      todas: sql<number>`count(*) filter (where ${cv.status} = 'aberta')::int`,
      minhas: sql<number>`count(*) filter (where ${cv.status} = 'aberta' and ${cv.assignedTo} = ${userId})::int`,
      nao_atribuidas: sql<number>`count(*) filter (where ${cv.status} = 'aberta' and ${cv.assignedTo} is null)::int`,
      resolvidas: sql<number>`count(*) filter (where ${cv.status} = 'resolvida')::int`,
      aguardando: sql<number>`count(*) filter (where ${cv.status} = 'aberta' and ${cv.awaitingSince} is not null and not ${cv.aiHandling} and ${awaitingLongEnough})::int`,
      unread: sql<number>`count(*) filter (where ${cv.status} = 'aberta' and ${cv.unread} > 0)::int`,
    })
    .from(cv);
  return row ?? { todas: 0, minhas: 0, nao_atribuidas: 0, resolvidas: 0, aguardando: 0, unread: 0 };
}
