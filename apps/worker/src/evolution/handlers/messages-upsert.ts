import type { MessageAuthor } from "@nexo/db";
import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { ingestMessage } from "../../messages/ingest.ts";
import {
  activeAgentId,
  attachPendingCrmMessage,
  findByWaMessageId,
  outgoingAuthor,
} from "../../messages/outgoing.ts";
import { type NormalizedMessage, normalizeMessage } from "../normalize-message.ts";
import type { EvolutionPayload, Handler, HandlerContext } from "../types.ts";

/** Evolution manda um objeto por evento; algumas versões mandam lista. */
export const messagesOf = (payload: EvolutionPayload): EvolutionPayload[] =>
  Array.isArray(payload.data) ? payload.data.map((data) => ({ ...payload, data })) : [payload];

/**
 * Mensagem que saiu do número da empresa e já existe: só promove `team_phone` a
 * `agent:<id>` quando chega o SEND_MESSAGE (envio pela API). Mensagem do CRM
 * (`user:<id>`) e do agente ficam como estão.
 */
async function reconcileExisting(
  ctx: HandlerContext,
  existing: typeof schema.messages.$inferSelect,
  msg: NormalizedMessage,
) {
  if (!msg.fromMe || msg.source !== "api" || existing.author !== "team_phone") return;
  const agentId = await activeAgentId(ctx.tx, ctx.organizationId);
  if (!agentId) return;
  await ctx.tx
    .update(schema.messages)
    .set({ author: `agent:${agentId}` })
    .where(eq(schema.messages.id, existing.id));
  ctx.emit({
    type: "message.updated",
    conversationId: existing.conversationId,
    messageId: existing.id,
    status: existing.status ?? "enviada",
  });
}

/**
 * MESSAGES_UPSERT e SEND_MESSAGE. Recebida → autor `contact`. Saiu do número da
 * empresa → casa com envio pendente do CRM, senão `agent:<id>` (SEND_MESSAGE com
 * agente ativo) ou `team_phone`. Contato que escreve sem ter card ganha o card automático.
 */
export const handleMessagesUpsert: Handler = async (ctx) => {
  for (const item of messagesOf(ctx.payload)) {
    const msg = normalizeMessage(item);
    if (!msg) continue;

    const existing = await findByWaMessageId(ctx.tx, ctx.connection.id, msg.waMessageId);
    if (existing) {
      await reconcileExisting(ctx, existing, msg);
      continue;
    }

    if (msg.fromMe) {
      const attached = await attachPendingCrmMessage(ctx.tx, {
        organizationId: ctx.organizationId,
        connectionId: ctx.connection.id,
        msg,
      });
      if (attached) {
        ctx.emit({
          type: "message.updated",
          conversationId: attached.conversationId,
          messageId: attached.id,
          status: attached.status ?? "enviada",
        });
        continue;
      }
    }

    const author: MessageAuthor = msg.fromMe
      ? await outgoingAuthor(ctx.tx, ctx.organizationId, msg)
      : "contact";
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
      direction: msg.fromMe ? "out" : "in",
    });
    if (result.hasMedia) {
      ctx.enqueueMedia({ organizationId: ctx.organizationId, messageId: result.messageId });
    }
    if (author === "contact") {
      const deal = await schema.ensureAutoDeal(
        ctx.tx,
        ctx.organizationId,
        result.contactId,
        result.conversationId,
      );
      if (deal) {
        ctx.emit({
          type: "deal.moved",
          dealId: deal.id,
          pipelineId: deal.pipelineId,
          stageId: deal.stageId,
        });
      }
    }
  }
};
