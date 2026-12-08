import * as schema from "@nexo/db";
import { type Db, withSuperadmin } from "@nexo/db";
import { and, asc, eq, isNull, lt } from "drizzle-orm";
import type { Publish } from "../evolution/types.ts";

/** Evento sem `processedAt` nem `error` há mais que isso perdeu o job (ver `requeueStuckEvents`). */
export const STUCK_EVENT_AFTER_MS = 2 * 60_000;
/** Envio pela caixa em "enviando" há mais que isso: a API caiu no meio da entrega. */
export const STUCK_SEND_AFTER_MS = 2 * 60_000;
/** Um evento volta à fila no máximo uma vez por janela. */
export const REQUEUE_WINDOW_MS = 5 * 60_000;
const BATCH = 200;

export interface StuckEvent {
  id: string;
  source: schema.WebhookSource;
}

/**
 * Eventos gravados que ficaram sem job: a API gravou e não conseguiu enfileirar (Redis fora,
 * API caindo) ou a fila esgotou as tentativas sem conseguir nem gravar o erro (Postgres fora).
 * `enqueue` põe o evento na fila da origem e devolve `false` se ele já tem job vivo.
 */
export async function requeueStuckEvents(
  deps: { db: Db; enqueue: (event: StuckEvent) => Promise<boolean> },
  olderThanMs = STUCK_EVENT_AFTER_MS,
): Promise<number> {
  const w = schema.webhookEvents;
  const stuck = await withSuperadmin(deps.db, (tx) =>
    tx
      .select({ id: w.id, source: w.source })
      .from(w)
      .where(
        and(
          isNull(w.processedAt),
          isNull(w.error),
          lt(w.receivedAt, new Date(Date.now() - olderThanMs)),
        ),
      )
      .orderBy(asc(w.receivedAt))
      .limit(BATCH),
  );
  let requeued = 0;
  for (const event of stuck) {
    if (await deps.enqueue(event)) requeued += 1;
  }
  return requeued;
}

/** O mínimo de uma fila do BullMQ que `requeueEvent` usa. */
export interface EventQueue {
  getJob(id: string): Promise<{ getState(): Promise<string> } | undefined>;
  add(name: string, data: { eventId: string }, opts: { jobId: string }): Promise<unknown>;
}

/** Estados em que o job ainda vai rodar: devolver de novo só duplicaria. */
const LIVE = new Set(["waiting", "active", "delayed", "prioritized", "waiting-children"]);

/**
 * Devolve um evento à fila com jobId novo (o antigo pode estar retido como concluído ou
 * falho). Não duplica se o job original, ou o desta janela ou da anterior, ainda vai rodar.
 */
export async function requeueEvent(
  queue: EventQueue,
  eventId: string,
  now = Date.now(),
): Promise<boolean> {
  const window = Math.floor(now / REQUEUE_WINDOW_MS);
  for (const id of [eventId, `${eventId}-s${window}`, `${eventId}-s${window - 1}`]) {
    const job = await queue.getJob(id);
    if (job && LIVE.has(await job.getState())) return false;
  }
  await queue.add("event", { eventId }, { jobId: `${eventId}-s${window}` });
  return true;
}

/**
 * Envio pela caixa preso em "enviando" (a API reiniciou no meio da entrega): vira "falhou"
 * com motivo, para a pessoa ver e usar "Tentar de novo". Se o WhatsApp tiver enviado, o eco
 * que chegar depois casa com a mensagem e a deixa "enviada".
 */
export async function failStuckSends(
  deps: { db: Db; publish: Publish },
  olderThanMs = STUCK_SEND_AFTER_MS,
): Promise<number> {
  const m = schema.messages;
  const failed = await withSuperadmin(deps.db, (tx) =>
    tx
      .update(m)
      .set({
        status: "falhou",
        error: "O envio não terminou (o servidor reiniciou); tente de novo",
      })
      .where(
        and(
          eq(m.status, "enviando"),
          eq(m.direction, "out"),
          lt(m.updatedAt, new Date(Date.now() - olderThanMs)),
        ),
      )
      .returning({ id: m.id, organizationId: m.organizationId, conversationId: m.conversationId }),
  );
  for (const row of failed) {
    try {
      await deps.publish(row.organizationId, {
        type: "message.updated",
        conversationId: row.conversationId,
        messageId: row.id,
        status: "falhou",
      });
    } catch (error) {
      console.error(`[worker] mensagem ${row.id} marcada como falha, mas não avisou a tela`, error);
    }
  }
  return failed.length;
}
