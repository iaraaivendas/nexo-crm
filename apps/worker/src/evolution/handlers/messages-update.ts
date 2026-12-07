import type { MessageStatus } from "@nexo/db";
import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { findByWaMessageId } from "../../messages/outgoing.ts";
import type { Handler } from "../types.ts";
import { messagesOf } from "./messages-upsert.ts";

/** Estados da Evolution/Baileys (nome ou número) → estado da mensagem no Nexo. */
const BY_NAME: Record<string, MessageStatus | null> = {
  ERROR: "falhou",
  PENDING: null,
  SERVER_ACK: "enviada",
  DELIVERY_ACK: "entregue",
  READ: "lida",
  PLAYED: "lida",
};
const BY_NUMBER = ["ERROR", "PENDING", "SERVER_ACK", "DELIVERY_ACK", "READ", "PLAYED"];
const RANK: Record<MessageStatus, number> = {
  enviando: 0,
  falhou: 0,
  enviada: 1,
  entregue: 2,
  lida: 3,
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : undefined;

export function mapEvolutionStatus(raw: unknown): MessageStatus | null {
  const name = typeof raw === "number" ? BY_NUMBER[raw] : typeof raw === "string" ? raw : undefined;
  return name ? (BY_NAME[name.toUpperCase()] ?? null) : null;
}

/** Estado só avança (enviada → entregue → lida); falha só antes de sair. */
function shouldApply(current: MessageStatus | null, next: MessageStatus): boolean {
  if (current === next) return false;
  if (next === "falhou") return current === null || current === "enviando" || current === "enviada";
  return RANK[next] > RANK[current ?? "enviando"];
}

/** MESSAGES_UPDATE: estado de entrega das mensagens que saíram. */
export const handleMessagesUpdate: Handler = async (ctx) => {
  for (const item of messagesOf(ctx.payload)) {
    const data = obj(item.data);
    const id = data?.keyId ?? obj(data?.key)?.id;
    const next = mapEvolutionStatus(data?.status ?? obj(data?.update)?.status);
    if (typeof id !== "string" || !next) continue;

    const message = await findByWaMessageId(ctx.tx, ctx.connection.id, id);
    if (message?.direction !== "out" || !shouldApply(message.status, next)) continue;

    await ctx.tx
      .update(schema.messages)
      .set({
        status: next,
        ...(next === "falhou" ? { error: "Falha informada pelo WhatsApp" } : {}),
      })
      .where(eq(schema.messages.id, message.id));
    ctx.emit({
      type: "message.updated",
      conversationId: message.conversationId,
      messageId: message.id,
      status: next,
    });
  }
};
