import * as schema from "@nexo/db";
import { type Db, withOrg, withSuperadmin } from "@nexo/db";
import type { RealtimeEvent } from "@nexo/shared";
import { eq, sql } from "drizzle-orm";
import { handleConnectionUpdate, handleQrcodeUpdated } from "./handlers/connection.ts";
import type { EvolutionPayload, Handler, Publish } from "./types.ts";

/** "CONNECTION_UPDATE" e "connection.update" viram "connection.update". */
export const normalizeEventName = (event: string) => event.toLowerCase().replace(/_/g, ".");

export const DEFAULT_HANDLERS: Record<string, Handler> = {
  "connection.update": handleConnectionUpdate,
  "qrcode.updated": handleQrcodeUpdated,
};

export interface ProcessDeps {
  db: Db;
  publish: Publish;
  /** Somam-se aos handlers padrão (e os substituem pelo mesmo nome). */
  handlers?: Record<string, Handler>;
}

/**
 * Processa um webhook_event da Evolution. Nunca relança: falha vira `error` no evento
 * (lista de reprocessamento da tela Saúde) e o worker segue.
 */
export async function processEvolutionEvent(deps: ProcessDeps, eventId: string): Promise<void> {
  const [event] = await withSuperadmin(deps.db, (tx) =>
    tx.select().from(schema.webhookEvents).where(eq(schema.webhookEvents.id, eventId)).limit(1),
  );
  if (!event) return;
  const orgId = event.organizationId;
  const name = normalizeEventName(event.event);
  const handler = { ...DEFAULT_HANDLERS, ...deps.handlers }[name];
  const outbox: RealtimeEvent[] = [];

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
            payload: event.payload as EvolutionPayload,
            emit: (e) => outbox.push(e),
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
    return;
  }

  for (const e of outbox) await deps.publish(orgId, e);
}
