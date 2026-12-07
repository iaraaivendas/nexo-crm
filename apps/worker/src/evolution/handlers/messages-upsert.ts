import type { MessageAuthor } from "@nexo/db";
import { ingestMessage } from "../../messages/ingest.ts";
import { normalizeMessage } from "../normalize-message.ts";
import type { EvolutionPayload, Handler } from "../types.ts";

/** Evolution manda um objeto por evento; algumas versões mandam lista. */
export const messagesOf = (payload: EvolutionPayload): EvolutionPayload[] =>
  Array.isArray(payload.data) ? payload.data.map((data) => ({ ...payload, data })) : [payload];

/**
 * MESSAGES_UPSERT: mensagem recebida (autor `contact`) ou enviada pelo celular da
 * empresa (`team_phone`). A autoria de envios pela API (Ana/CRM) é da Task 15.
 */
export const handleMessagesUpsert: Handler = async (ctx) => {
  for (const item of messagesOf(ctx.payload)) {
    const msg = normalizeMessage(item);
    if (!msg) continue;
    const author: MessageAuthor = msg.fromMe ? "team_phone" : "contact";
    const result = await ingestMessage(ctx.tx, {
      organizationId: ctx.organizationId,
      connectionId: ctx.connection.id,
      msg,
      author,
      raw: item.data,
    });
    if (!result) continue;
    ctx.emit({
      type: "message.created",
      conversationId: result.conversationId,
      messageId: result.messageId,
    });
    if (result.hasMedia) {
      ctx.enqueueMedia({ organizationId: ctx.organizationId, messageId: result.messageId });
    }
  }
};
