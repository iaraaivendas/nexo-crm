import * as schema from "@nexo/db";
import { type Db, withOrg, withSuperadmin } from "@nexo/db";
import type { MediaJob, RealtimeEvent } from "@nexo/shared";
import { eq, sql } from "drizzle-orm";
import { isTransientDbError } from "../lib/transient-error.ts";
import { handleConnectionUpdate, handleQrcodeUpdated } from "./handlers/connection.ts";
import { handleMessagesUpdate } from "./handlers/messages-update.ts";
import { handleMessagesUpsert } from "./handlers/messages-upsert.ts";
import { handleSendMessage } from "./handlers/send-message.ts";
import type { Handler, Publish } from "./types.ts";

/** "CONNECTION_UPDATE" e "connection.update" viram "connection.update". */
export const normalizeEventName = (event: string) => event.toLowerCase().replace(/_/g, ".");

export const DEFAULT_HANDLERS: Record<string, Handler> = {
  "connection.update": handleConnectionUpdate,
  "qrcode.updated": handleQrcodeUpdated,
  "messages.upsert": handleMessagesUpsert,
  "send.message": handleSendMessage,
  "messages.update": handleMessagesUpdate,
};

export interface ProcessDeps {
  db: Db;
  publish: Publish;
  /** Enfileira o download de mídia (fila media-download). */
  enqueueMedia?: (job: MediaJob) => Promise<void>;
  /** Somam-se aos handlers padrão (e os substituem pelo mesmo nome). */
  handlers?: Record<string, Handler>;
}

/**
 * Processa um webhook_event de qualquer provedor de WhatsApp com os tratadores dele (o mapa
 * é por provedor: o "messages.update" da Uazapi nunca cai no da Evolution). Falha vira
 * `error` no evento (lista de reprocessamento da tela Saúde) e o worker segue; só a falha
 * passageira do banco é relançada, para a fila tentar de novo (o sucesso depois limpa o erro).
 */
export async function processWebhookEvent<P>(
  deps: Omit<ProcessDeps, "handlers">,
  eventId: string,
  handlers: Record<string, Handler<P>>,
): Promise<void> {
  const [event] = await withSuperadmin(deps.db, (tx) =>
    tx.select().from(schema.webhookEvents).where(eq(schema.webhookEvents.id, eventId)).limit(1),
  );
  // Já processado: a fila e a varredura (maintenance/sweep.ts) podem entregar o mesmo evento.
  if (!event || event.processedAt) return;
  const orgId = event.organizationId;
  const name = normalizeEventName(event.event);
  const handler = handlers[name];
  const outbox: RealtimeEvent[] = [];
  const mediaJobs: MediaJob[] = [];

  try {
    await withOrg(deps.db, orgId, async (tx) => {
      const [connection] = event.connectionId
        ? await tx
            .select()
            .from(schema.whatsappConnections)
            .where(eq(schema.whatsappConnections.id, event.connectionId))
        : [];
      if (connection) {
        await tx
          .update(schema.whatsappConnections)
          .set({ lastEventAt: new Date() })
          .where(eq(schema.whatsappConnections.id, connection.id));
        if (handler) {
          await handler({
            tx,
            organizationId: orgId,
            connection,
            event,
            payload: event.payload as P,
            emit: (e) => outbox.push(e),
            enqueueMedia: (job) => mediaJobs.push(job),
          });
        }
      }
      await tx
        .update(schema.webhookEvents)
        .set({
          processedAt: new Date(),
          error: null,
          attempts: sql`${schema.webhookEvents.attempts} + 1`,
        })
        .where(eq(schema.webhookEvents.id, event.id));
    });
  } catch (error) {
    const message =
      error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
    await withOrg(deps.db, orgId, async (tx) => {
      await tx
        .update(schema.webhookEvents)
        .set({ error: message.slice(0, 4000), attempts: sql`${schema.webhookEvents.attempts} + 1` })
        .where(eq(schema.webhookEvents.id, event.id));
      if (event.connectionId) {
        await tx
          .update(schema.whatsappConnections)
          .set({ lastEventAt: new Date() })
          .where(eq(schema.whatsappConnections.id, event.connectionId));
      }
    });
    if (isTransientDbError(error)) throw error;
    return;
  }

  // Depois do commit: falha aqui não desfaz o evento (fica no log; a mídia pode ser pedida de novo).
  try {
    for (const job of mediaJobs) await deps.enqueueMedia?.(job);
    for (const e of outbox) await deps.publish(orgId, e);
  } catch (error) {
    console.error(`[worker] evento ${event.id} gravado, mas falhou ao avisar/enfileirar`, error);
  }
}

/** Evento da Evolution: os tratadores padrão, com os de `deps.handlers` por cima. */
export async function processEvolutionEvent(deps: ProcessDeps, eventId: string): Promise<void> {
  await processWebhookEvent(deps, eventId, { ...DEFAULT_HANDLERS, ...deps.handlers });
}
