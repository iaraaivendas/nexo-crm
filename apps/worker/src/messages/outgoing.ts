import type { MessageAuthor, Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import { and, asc, eq, gt, isNull, like, sql } from "drizzle-orm";
import type { NormalizedMessage } from "../evolution/normalize-message.ts";

const m = schema.messages;

export async function findByWaMessageId(tx: Tx, connectionId: string, waMessageId: string) {
  const [row] = await tx
    .select()
    .from(m)
    .where(and(eq(m.connectionId, connectionId), eq(m.waMessageId, waMessageId)))
    .limit(1);
  return row;
}

/** Agente ativo da organização (o mais antigo, se houver mais de um). */
export async function activeAgentId(tx: Tx, organizationId: string): Promise<string | null> {
  const [agent] = await tx
    .select({ id: schema.agents.id })
    .from(schema.agents)
    .where(and(eq(schema.agents.organizationId, organizationId), eq(schema.agents.active, true)))
    .orderBy(asc(schema.agents.createdAt))
    .limit(1);
  return agent?.id ?? null;
}

/**
 * Autor de uma mensagem que saiu do número da empresa sem passar pelo CRM:
 * envio pela API (SEND_MESSAGE) com agente ativo → `agent:<id>`; senão o celular.
 */
export async function outgoingAuthor(
  tx: Tx,
  organizationId: string,
  msg: NormalizedMessage,
): Promise<MessageAuthor> {
  if (msg.source !== "api") return "team_phone";
  const agentId = await activeAgentId(tx, organizationId);
  return agentId ? `agent:${agentId}` : "team_phone";
}

/**
 * O eco do envio feito pela caixa pode chegar antes de a API gravar o waMessageId.
 * Casa com a mensagem pendente do CRM na mesma conversa (mesmo tipo e texto, últimos
 * 5 min) para não duplicar.
 */
export async function attachPendingCrmMessage(
  tx: Tx,
  input: { organizationId: string; connectionId: string; msg: NormalizedMessage },
) {
  const { msg } = input;
  const c = schema.contacts;
  const [contact] = await tx
    .select({ id: c.id })
    .from(c)
    .where(
      msg.phone
        ? and(eq(c.organizationId, input.organizationId), eq(c.phone, msg.phone))
        : and(
            eq(c.organizationId, input.organizationId),
            eq(c.waJid, msg.remoteJid),
            isNull(c.phone),
          ),
    )
    .limit(1);
  if (!contact) return null;
  const cv = schema.conversations;
  const [conversation] = await tx
    .select({ id: cv.id })
    .from(cv)
    .where(and(eq(cv.contactId, contact.id), eq(cv.connectionId, input.connectionId)))
    .limit(1);
  if (!conversation) return null;

  const [pending] = await tx
    .select({ id: m.id })
    .from(m)
    .where(
      and(
        eq(m.conversationId, conversation.id),
        isNull(m.waMessageId),
        eq(m.status, "enviando"),
        like(m.author, "user:%"),
        eq(m.type, msg.type),
        msg.text === null ? isNull(m.text) : eq(m.text, msg.text),
        gt(m.createdAt, sql`now() - interval '5 minutes'`),
      ),
    )
    .orderBy(asc(m.createdAt))
    .limit(1);
  if (!pending) return null;

  const [updated] = await tx
    .update(m)
    .set({ waMessageId: msg.waMessageId, connectionId: input.connectionId, status: "enviada" })
    .where(eq(m.id, pending.id))
    .returning({ id: m.id, conversationId: m.conversationId, status: m.status });
  return updated ?? null;
}
