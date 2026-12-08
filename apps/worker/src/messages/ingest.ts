import * as schema from "@nexo/db";
import {
  type MessageAuthor,
  type MessageStatus,
  messagePreview,
  orgTimezone,
  recordMessageTimeline,
  type Tx,
} from "@nexo/db";
import { and, asc, eq, type SQL, sql } from "drizzle-orm";
import type { NormalizedMessage } from "../evolution/normalize-message.ts";

type Contact = typeof schema.contacts.$inferSelect;
type Conversation = typeof schema.conversations.$inferSelect;

const PLACEHOLDER_NAME = "Contato do WhatsApp";

/**
 * Onde achar o contato da mensagem: por telefone (único na organização) e, sem telefone
 * (@lid sem o número alternativo), pelo JID, preferindo o contato que já tem telefone
 * (a mesma pessoa, que antes veio com o número).
 */
export function contactLookup(
  organizationId: string,
  msg: NormalizedMessage,
): { where: SQL | undefined; order: SQL[] } {
  const c = schema.contacts;
  return msg.phone
    ? { where: and(eq(c.organizationId, organizationId), eq(c.phone, msg.phone)), order: [] }
    : {
        where: and(eq(c.organizationId, organizationId), eq(c.waJid, msg.remoteJid)),
        order: [sql`${c.phone} is null`, asc(c.createdAt)],
      };
}

const isLid = (jid: string) => jid.endsWith("@lid");

/**
 * Acha ou cria o contato da mensagem (ver `contactLookup`). O nome do perfil só vem de
 * mensagem recebida e só substitui nome provisório (telefone), nunca um nome editado pela
 * equipe. Contato achado pelo número guarda o @lid, para a próxima mensagem só com o @lid.
 */
export async function upsertContactFromMessage(
  tx: Tx,
  organizationId: string,
  msg: NormalizedMessage,
): Promise<Contact> {
  const c = schema.contacts;
  const profileName = msg.fromMe ? null : msg.pushName?.trim() || null;
  const { where, order } = contactLookup(organizationId, msg);
  const find = async () =>
    (
      await tx
        .select()
        .from(c)
        .where(where)
        .orderBy(...order)
        .limit(1)
    )[0];
  const complete = async (existing: Contact) => {
    const provisional = existing.name === existing.phone || existing.name === PLACEHOLDER_NAME;
    const patch: Partial<Contact> = {};
    if (profileName && provisional) patch.name = profileName;
    if (!existing.waJid || (isLid(msg.remoteJid) && existing.waJid !== msg.remoteJid)) {
      patch.waJid = msg.remoteJid;
    }
    if (Object.keys(patch).length === 0) return existing;
    const [updated] = await tx.update(c).set(patch).where(eq(c.id, existing.id)).returning();
    return updated ?? existing;
  };

  const existing = await find();
  if (existing) return complete(existing);

  const [created] = await tx
    .insert(c)
    .values({
      organizationId,
      name: profileName ?? msg.phone ?? PLACEHOLDER_NAME,
      phone: msg.phone,
      waJid: msg.remoteJid,
      origin: "whatsapp",
    })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  // Outra fila (a da Ana) ou a API gravou o mesmo contato agora há pouco: usa o dela.
  const raced = await find();
  if (!raced) throw new Error("falha ao criar contato");
  return complete(raced);
}

/**
 * Uma conversa por contato e conexão. Mensagem recebida reabre a resolvida e soma
 * em `unread`; resposta do celular da empresa zera `unread` (alguém já viu).
 */
export async function upsertConversation(
  tx: Tx,
  input: {
    organizationId: string;
    connectionId: string;
    contactId: string;
    msg: NormalizedMessage;
    markRead: boolean;
  },
): Promise<Conversation> {
  const cv = schema.conversations;
  const inbound = !input.msg.fromMe;
  const preview = messagePreview(input.msg);
  const find = async () =>
    (
      await tx
        .select()
        .from(cv)
        .where(and(eq(cv.contactId, input.contactId), eq(cv.connectionId, input.connectionId)))
        .limit(1)
    )[0];
  let existing = await find();

  if (!existing) {
    const [created] = await tx
      .insert(cv)
      .values({
        organizationId: input.organizationId,
        connectionId: input.connectionId,
        contactId: input.contactId,
        status: "aberta",
        unread: inbound ? 1 : 0,
        awaitingSince: inbound ? input.msg.sentAt : null,
        lastMessageAt: input.msg.sentAt,
        lastMessagePreview: preview,
      })
      .onConflictDoNothing()
      .returning();
    if (created) return created;
    // A equipe abriu a mesma conversa pela API agora há pouco: segue como conversa existente.
    existing = await find();
    if (!existing) throw new Error("falha ao criar conversa");
  }

  const isLatest = !existing.lastMessageAt || input.msg.sentAt >= existing.lastMessageAt;
  const [updated] = await tx
    .update(cv)
    .set({
      ...(inbound ? { status: "aberta" as const, resolvedAt: null } : {}),
      awaitingSince: inbound ? sql`coalesce(${cv.awaitingSince}, ${input.msg.sentAt})` : null,
      unread: inbound ? sql`${cv.unread} + 1` : input.markRead ? 0 : existing.unread,
      ...(isLatest ? { lastMessageAt: input.msg.sentAt, lastMessagePreview: preview } : {}),
    })
    .where(eq(cv.id, existing.id))
    .returning();
  if (!updated) throw new Error("falha ao atualizar conversa");
  return updated;
}

/** Payload bruto sem base64 (pode ter megabytes). */
function stripBase64(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const clone = structuredClone(raw) as Record<string, unknown>;
  const message = clone.message as Record<string, unknown> | undefined;
  if (message && "base64" in message) delete message.base64;
  return clone;
}

export interface IngestResult {
  messageId: string;
  conversationId: string;
  contactId: string;
  hasMedia: boolean;
}

/**
 * Grava uma mensagem normalizada: contato, conversa, mensagem e linha do tempo.
 * Idempotente por (conexão, waMessageId): repetida devolve `null` e não mexe em nada.
 */
export async function ingestMessage(
  tx: Tx,
  input: {
    organizationId: string;
    connectionId: string;
    msg: NormalizedMessage;
    author: MessageAuthor;
    raw: unknown;
  },
): Promise<IngestResult | null> {
  const m = schema.messages;
  const { msg } = input;
  const [dup] = await tx
    .select({ id: m.id })
    .from(m)
    .where(and(eq(m.connectionId, input.connectionId), eq(m.waMessageId, msg.waMessageId)))
    .limit(1);
  if (dup) return null;

  const timeZone = await orgTimezone(tx, input.organizationId);

  const contact = await upsertContactFromMessage(tx, input.organizationId, msg);
  const conversation = await upsertConversation(tx, {
    organizationId: input.organizationId,
    connectionId: input.connectionId,
    contactId: contact.id,
    msg,
    markRead: msg.fromMe && input.author === "team_phone",
  });

  const status: MessageStatus | null = msg.fromMe ? "enviada" : null;
  const [row] = await tx
    .insert(m)
    .values({
      organizationId: input.organizationId,
      conversationId: conversation.id,
      connectionId: input.connectionId,
      waMessageId: msg.waMessageId,
      direction: msg.fromMe ? "out" : "in",
      author: input.author,
      type: msg.type,
      text: msg.text,
      mediaMime: msg.media?.mimetype ?? null,
      mediaFileName: msg.media?.fileName ?? null,
      mediaStatus: msg.media ? "pendente" : null,
      meta: msg.meta ?? null,
      status,
      sentAt: msg.sentAt,
      raw: stripBase64(input.raw),
    })
    .returning({ id: m.id });
  if (!row) throw new Error("falha ao gravar mensagem");

  await recordMessageTimeline(tx, {
    organizationId: input.organizationId,
    contactId: contact.id,
    conversationId: conversation.id,
    direction: msg.fromMe ? "out" : "in",
    author: input.author,
    sentAt: msg.sentAt,
    preview: messagePreview(msg),
    timeZone,
  });

  return {
    messageId: row.id,
    conversationId: conversation.id,
    contactId: contact.id,
    hasMedia: Boolean(msg.media),
  };
}
