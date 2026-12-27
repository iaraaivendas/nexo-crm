import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, lte, or, sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { type AgentNotice, type AgentNoticeAction, agentNotices, agents } from "./schema/index.ts";
import { type Tx, withSuperadmin } from "./with-org.ts";

/** A Ana fica muda 48 h; o silêncio é renovado bem antes disso. */
export const NOTICE_RENEW_AFTER_MS = 24 * 60 * 60_000;
/** "enviando" há mais que isso: o worker caiu no meio da entrega. */
export const NOTICE_STUCK_AFTER_MS = 2 * 60_000;
/** Primeira nova tentativa; dobra a cada falha até o teto. */
export const NOTICE_RETRY_BASE_MS = 5_000;
export const NOTICE_RETRY_MAX_MS = 5 * 60_000;

export interface QueueAgentNoticeInput {
  organizationId: string;
  conversationId: string;
  agentId: string;
  action: AgentNoticeAction;
  /** E.164; sem telefone o aviso fica `sem_telefone`. */
  phone: string | null;
  by: { id: string; name: string };
  now?: Date;
}

/**
 * Grava o aviso dentro da transação do clique. Troca o aviso anterior da conversa, com
 * `eventId` novo: só o mais novo vale.
 */
export async function queueAgentNotice(tx: Tx, input: QueueAgentNoticeInput): Promise<AgentNotice> {
  const now = input.now ?? new Date();
  const values = {
    agentId: input.agentId,
    action: input.action,
    eventId: randomUUID(),
    phone: input.phone,
    requestedAt: now,
    requestedBy: input.by.id,
    requestedByName: input.by.name,
    renewal: false,
    status: input.phone ? ("pendente" as const) : ("sem_telefone" as const),
    attempts: 0,
    nextAttemptAt: now,
    lastAttemptAt: null,
    deliveredAt: null,
    lastError: null,
    renewAt: null,
  };
  const [row] = await tx
    .insert(agentNotices)
    .values({
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      ...values,
    })
    .onConflictDoUpdate({ target: agentNotices.conversationId, set: values })
    .returning();
  if (!row) throw new Error("falha ao gravar o aviso ao agente");
  return row;
}

export interface ClaimedAgentNotice extends AgentNotice {
  webhookUrl: string;
  webhookSecretEncrypted: string;
}

/** Atraso da próxima tentativa depois de `attempts` tentativas. */
export function noticeRetryDelay(attempts: number, baseMs = NOTICE_RETRY_BASE_MS): number {
  const exponent = Math.max(0, Math.min(attempts - 1, 20));
  return Math.min(baseMs * 2 ** exponent, NOTICE_RETRY_MAX_MS);
}

/**
 * Reserva os avisos a entregar (de todas as organizações, para o worker): pendentes, falhos
 * na hora da nova tentativa, presos em "enviando" e renovações vencidas. `SKIP LOCKED`
 * impede que dois workers entreguem o mesmo aviso.
 */
export async function claimDueAgentNotices(
  db: Db,
  { now = new Date(), limit = 20 }: { now?: Date; limit?: number } = {},
): Promise<ClaimedAgentNotice[]> {
  const n = agentNotices;
  const stuckBefore = new Date(now.getTime() - NOTICE_STUCK_AFTER_MS);
  return withSuperadmin(db, async (tx) => {
    const due = await tx
      .select({ notice: n, agent: agents })
      .from(n)
      .innerJoin(agents, eq(agents.id, n.agentId))
      .where(
        or(
          and(inArray(n.status, ["pendente", "falhou"]), lte(n.nextAttemptAt, now)),
          and(eq(n.status, "enviando"), lte(n.lastAttemptAt, stuckBefore)),
          and(
            eq(n.status, "entregue"),
            eq(n.action, "assumida"),
            isNotNull(n.renewAt),
            lte(n.renewAt, now),
          ),
        ),
      )
      .orderBy(asc(n.nextAttemptAt))
      .limit(limit)
      .for("update", { of: n, skipLocked: true });

    const claimed: ClaimedAgentNotice[] = [];
    for (const { notice, agent } of due) {
      if (!agent.active || !agent.webhookUrl || !agent.webhookSecretEncrypted) {
        await tx.update(n).set({ status: "sem_ligacao" }).where(eq(n.id, notice.id));
        continue;
      }
      const renewing = notice.status === "entregue";
      const [row] = await tx
        .update(n)
        .set({
          status: "enviando",
          attempts: sql`${n.attempts} + 1`,
          lastAttemptAt: now,
          ...(renewing && {
            eventId: randomUUID(),
            requestedAt: now,
            renewal: true,
            renewAt: null,
            deliveredAt: null,
          }),
        })
        .where(eq(n.id, notice.id))
        .returning();
      if (!row) continue;
      claimed.push({
        ...row,
        webhookUrl: agent.webhookUrl,
        webhookSecretEncrypted: agent.webhookSecretEncrypted,
      });
    }
    return claimed;
  });
}

export interface AgentNoticeResult {
  id: string;
  /** Só grava se o aviso ainda é este: um clique novo no meio da entrega vence. */
  eventId: string;
  ok: boolean;
  error?: string;
  now?: Date;
  retryBaseMs?: number;
}

/** Grava o resultado da entrega. Devolve a linha atualizada, ou nada se o aviso já mudou. */
export async function recordAgentNoticeResult(
  db: Db,
  result: AgentNoticeResult,
): Promise<AgentNotice | undefined> {
  const n = agentNotices;
  const now = result.now ?? new Date();
  return withSuperadmin(db, async (tx) => {
    const [current] = await tx
      .select()
      .from(n)
      .where(and(eq(n.id, result.id), eq(n.eventId, result.eventId), eq(n.status, "enviando")))
      .for("update");
    if (!current) return undefined;
    const patch = result.ok
      ? {
          status: "entregue" as const,
          deliveredAt: now,
          lastError: null,
          renewAt:
            current.action === "assumida" ? new Date(now.getTime() + NOTICE_RENEW_AFTER_MS) : null,
        }
      : {
          status: "falhou" as const,
          lastError: result.error ?? "falha desconhecida",
          nextAttemptAt: new Date(
            now.getTime() + noticeRetryDelay(current.attempts, result.retryBaseMs),
          ),
        };
    const [row] = await tx.update(n).set(patch).where(eq(n.id, current.id)).returning();
    return row;
  });
}

/** Avisos das conversas, para a tela mostrar o estado real. */
export async function agentNoticesByConversation(
  tx: Tx,
  conversationIds: string[],
): Promise<Map<string, AgentNotice>> {
  if (conversationIds.length === 0) return new Map();
  const rows = await tx
    .select()
    .from(agentNotices)
    .where(inArray(agentNotices.conversationId, conversationIds));
  return new Map(rows.map((r) => [r.conversationId, r]));
}
