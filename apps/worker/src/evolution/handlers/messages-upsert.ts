import { handleIncomingMessage } from "../../messages/handle-incoming.ts";
import { normalizeMessage } from "../normalize-message.ts";
import type { EvolutionPayload, Handler } from "../types.ts";

/** Evolution manda um objeto por evento; algumas versões mandam lista. */
export const messagesOf = (payload: EvolutionPayload): EvolutionPayload[] =>
  Array.isArray(payload.data) ? payload.data.map((data) => ({ ...payload, data })) : [payload];

/**
 * MESSAGES_UPSERT e SEND_MESSAGE: normaliza cada mensagem e a entrega a
 * `handleIncomingMessage`, que é a mesma para todo provedor.
 */
export const handleMessagesUpsert: Handler = async (ctx) => {
  for (const item of messagesOf(ctx.payload)) {
    const msg = normalizeMessage(item);
    if (!msg) continue;
    await handleIncomingMessage(ctx, msg, item.data);
  }
};
