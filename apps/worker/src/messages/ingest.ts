import type { MessageAuthor, MessageStatus, Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import { and, eq, isNull, sql } from "drizzle-orm";
import { messagePreview, type NormalizedMessage } from "../evolution/normalize-message.ts";

type Contact = typeof schema.contacts.$inferSelect;
type Conversation = typeof schema.conversations.$inferSelect;

const PLACEHOLDER_NAME = "Contato do WhatsApp";

/**
 * Acha ou cria o contato da mensagem: por telefone (único na organização) e, sem
 * telefone (@lid), pelo JID. O nome do perfil só vem de mensagem recebida e só
 * substitui nome provisório (telefone), nunca um nome editado pela equipe.
 */
export async function upsertContactFromMessage(
  tx: Tx,
  organizationId: string,
  msg: NormalizedMessage,
): Promise<Contact> {
  const c = schema.contacts;
  const profileName = msg.fromMe ? null : msg.pushName?.trim() || null;
  const where = msg.phone
    ? and(eq(c.organizationId, organizationId), eq(c.phone, msg.phone))
    : and(eq(c.organizationId, organizationId), eq(c.waJid, msg.remoteJid), isNull(c.phone));

  const [existing] = await tx.select().from(c).where(where).limit(1);
  if (existing) {
    const provisional = existing.name === existing.phone || existing.name === PLACEHOLDER_NAME;
    const patch: Partial<Contact> = {};
    if (profileName && provisional) patch.name = profileName;
    if (!existing.waJid) patch.waJid = msg.remoteJid;
    if (Object.keys(patch).length === 0) return existing;
    const [updated] = await tx.update(c).set(patch).where(eq(c.id, existing.id)).returning();
    return updated ?? existing;
  }

  const [created] = await tx
    .insert(c)
    .values({
      organizationId,
      name: profileName ?? msg.phone ?? PLACEHOLDER_NAME,
      phone: msg.phone,
      waJid: msg.remoteJid,
      origin: "whatsapp",
    })
    .returning();
  if (!created) throw new Error("falha ao criar contato");
  return created;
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
  const [existing] = await tx
    .select()
    .from(cv)
    .where(and(eq(cv.contactId, input.contactId), eq(cv.connectionId, input.connectionId)))
    .limit(1);

  if (!existing) {
    const [created] = await tx
      .insert(cv)
      .values({
        organizationId: input.organizationId,
        connectionId: input.connectionId,
        contactId: input.contactId,
        status: "aberta",
        unread: inbound ? 1 : 0,
        lastMessageAt: input.msg.sentAt,
        lastMessagePreview: preview,
      })
      .returning();
    if (!created) throw new Error("falha ao criar conversa");
    return created;
  }

  const isLatest = !existing.lastMessageAt || input.msg.sentAt >= existing.lastMessageAt;
  const [updated] = await tx
    .update(cv)
    .set({
      ...(inbound ? { status: "aberta" as const, resolvedAt: null } : {}),
      unread: inbound ? sql`${cv.unread} + 1` : input.markRead ? 0 : existing.unread,
      ...(isLatest ? { lastMessageAt: input.msg.sentAt, lastMessagePreview: preview } : {}),
    })
    .where(eq(cv.id, existing.id))
    .returning();
  if (!updated) throw new Error("falha ao atualizar conversa");
  return updated;
}

/** Data local (AAAA-MM-DD) no fuso da organização. */
const localDay = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

/** Linha do tempo: um resumo de mensagens por conversa e dia (não uma linha por mensagem). */
export async function recordMessageTimeline(
  tx: Tx,
  input: {
    organizationId: string;
    contactId: string;
    conversationId: string;
    msg: NormalizedMessage;
    timeZone: string;
  },
): Promise<void> {
  const t = schema.timelineEvents;
  const inbound = input.msg.fromMe ? 0 : 1;
  const at = input.msg.sentAt.toISOString();
  const data = {
    conversationId: input.conversationId,
    count: 1,
    in: inbound,
    out: 1 - inbound,
    firstAt: at,
    lastAt: at,
    lastPreview: messagePreview(input.msg),
  };
  await tx
    .insert(t)
    .values({
      organizationId: input.organizationId,
      contactId: input.contactId,
      type: "mensagem",
      author: "system",
      data,
      occurredAt: input.msg.sentAt,
      dedupeKey: `mensagem:${input.conversationId}:${localDay(input.msg.sentAt, input.timeZone)}`,
    })
    .onConflictDoUpdate({
      target: [t.organizationId, t.dedupeKey],
      set: {
        data: sql`${t.data} || jsonb_build_object(
          'count', coalesce((${t.data}->>'count')::int, 0) + 1,
          'in', coalesce((${t.data}->>'in')::int, 0) + ${inbound}::int,
          'out', coalesce((${t.data}->>'out')::int, 0) + ${1 - inbound}::int,
          'lastAt', excluded.data->'lastAt',
          'lastPreview', excluded.data->'lastPreview'
        )`,
        updatedAt: new Date(),
      },
    });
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

  const [org] = await tx
    .select({ timezone: schema.organization.timezone })
    .from(schema.organization)
    .where(eq(schema.organization.id, input.organizationId));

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
    msg,
    timeZone: org?.timezone ?? "America/Sao_Paulo",
  });

  return {
    messageId: row.id,
    conversationId: conversation.id,
    contactId: contact.id,
    hasMedia: Boolean(msg.media),
  };
}
