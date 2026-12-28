import type { MessageStatus } from "@nexo/db";
import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import type { HandlerContext } from "../evolution/types.ts";
import { findByWaMessageId } from "./outgoing.ts";

const RANK: Record<MessageStatus, number> = {
  enviando: 0,
  falhou: 0,
  enviada: 1,
  entregue: 2,
  lida: 3,
};

/** Estado só avança (enviada → entregue → lida); falha só antes de sair. */
function shouldApply(current: MessageStatus | null, next: MessageStatus): boolean {
  if (current === next) return false;
  if (next === "falhou") return current === null || current === "enviando" || current === "enviada";
  return RANK[next] > RANK[current ?? "enviando"];
}

/**
 * Aplica o estado de entrega a uma mensagem que saiu (a recebida não tem estado) e avisa a
 * tela. Igual para todo provedor de WhatsApp (Evolution, Uazapi).
 */
export async function applyStatus(
  ctx: HandlerContext<unknown>,
  waMessageId: string,
  next: MessageStatus,
  error?: string,
): Promise<void> {
  const message = await findByWaMessageId(ctx.tx, ctx.connection.id, waMessageId);
  if (message?.direction !== "out" || !shouldApply(message.status, next)) return;

  await ctx.tx
    .update(schema.messages)
    .set({
      status: next,
      ...(next === "falhou" ? { error: error ?? "Falha informada pelo WhatsApp" } : {}),
    })
    .where(eq(schema.messages.id, message.id));
  ctx.emit({
    type: "message.updated",
    conversationId: message.conversationId,
    messageId: message.id,
    status: next,
  });
}
