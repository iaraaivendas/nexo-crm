import type { ConnectionStatus, MessageStatus } from "@nexo/db";
import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { type ProcessDeps, processWebhookEvent } from "../evolution/process-event.ts";
import type { Handler } from "../evolution/types.ts";
import { handleIncomingMessage } from "../messages/handle-incoming.ts";
import { applyStatus } from "../messages/status.ts";
import { normalizeUazapiMessage, type UazapiPayload } from "./normalize.ts";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : undefined;

/** Estado de recibo da Uazapi (`state`) → estado da mensagem no Nexo. Os demais não mudam nada. */
export function mapUazapiState(raw: unknown): MessageStatus | null {
  switch (raw) {
    case "Delivered":
      return "entregue";
    case "Read":
    case "Played":
      return "lida";
    default:
      return null;
  }
}

/**
 * `instance.status` da Uazapi (aviso `connection` e GET /instance/status) → estado no CRM.
 * `hibernated` (instância adormecida por inatividade) não envia nem recebe: conta como
 * desconectada. Qualquer outro valor é `null` e não muda nada.
 */
export function mapUazapiConnectionStatus(raw: unknown): ConnectionStatus | null {
  switch (raw) {
    case "connected":
      return "connected";
    case "connecting":
      return "connecting";
    case "disconnected":
    case "hibernated":
      return "disconnected";
    default:
      return null;
  }
}

/** Aviso `messages`: a mesma entrada de mensagem de qualquer provedor. */
const handleMessages: Handler<UazapiPayload> = async (ctx) => {
  const msg = normalizeUazapiMessage(ctx.payload);
  if (!msg) return;
  await handleIncomingMessage(ctx, msg, ctx.payload);
};

/** Recibos de grupo e mensagens apagadas não mexem no estado de entrega. */
const IGNORED_UPDATES = new Set(["GroupReceipts", "DeletedMessage"]);

/** Aviso `messages_update`: recibo de entrega/leitura das mensagens que saíram. */
const handleMessagesUpdate: Handler<UazapiPayload> = async (ctx) => {
  const { type, state } = ctx.payload;
  if (typeof type === "string" && IGNORED_UPDATES.has(type)) return;
  const event = obj(ctx.payload.event);
  const next = mapUazapiState(type === "ReadReceipt" ? (state ?? event?.Type) : state);
  if (!next) return;
  const ids = Array.isArray(event?.MessageIDs) ? event.MessageIDs : [];
  for (const id of ids) {
    if (typeof id === "string" && id) await applyStatus(ctx, id, next);
  }
};

/** Aviso `connection`: o estado da instância; conectada grava o número do dono. */
const handleConnection: Handler<UazapiPayload> = async ({ tx, connection, payload, emit }) => {
  const status = mapUazapiConnectionStatus(obj(payload.instance)?.status);
  if (!status) return;
  const digits = typeof payload.owner === "string" ? payload.owner.replace(/\D/g, "") : "";
  await tx
    .update(schema.whatsappConnections)
    .set({ status, ...(status === "connected" && digits ? { phone: `+${digits}` } : {}) })
    .where(eq(schema.whatsappConnections.id, connection.id));
  if (status !== connection.status) {
    emit({ type: "connection.updated", connectionId: connection.id, state: status });
  }
};

/** Chaves no formato de `normalizeEventName(EventType)`: "messages_update" vira "messages.update". */
export const UAZAPI_HANDLERS: Record<string, Handler<UazapiPayload>> = {
  messages: handleMessages,
  "messages.update": handleMessagesUpdate,
  connection: handleConnection,
};

/** Evento da Uazapi (fila `uazapi-events`): só os tratadores dela. */
export async function processUazapiEvent(
  deps: Omit<ProcessDeps, "handlers">,
  eventId: string,
): Promise<void> {
  await processWebhookEvent(deps, eventId, UAZAPI_HANDLERS);
}
