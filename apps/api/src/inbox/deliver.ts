import * as schema from "@nexo/db";
import { messagePreview, orgTimezone, recordMessageTimeline, withOrg } from "@nexo/db";
import { EvolutionError, type MediaToSend } from "@nexo/evolution";
import type { RealtimeEvent } from "@nexo/shared";
import { mediaKey } from "@nexo/storage";
import { and, eq, isNull, ne, notLike } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

type MessageRow = typeof schema.messages.$inferSelect;
type Conversation = typeof schema.conversations.$inferSelect;

export interface OutgoingFile {
  body: Buffer;
  mimetype: string;
  fileName: string;
}

export const mediaTypeOf = (mime: string): MediaToSend["mediatype"] =>
  mime.startsWith("image/")
    ? "image"
    : mime.startsWith("video/")
      ? "video"
      : mime.startsWith("audio/")
        ? "audio"
        : "document";

async function publish(app: FastifyInstance, orgId: string, event: RealtimeEvent) {
  try {
    await app.realtime?.publish(orgId, event);
  } catch (error) {
    app.log.warn({ error }, "falha ao publicar evento de tempo real");
  }
}

/**
 * Grava a mensagem do usuário (`enviando`) antes de qualquer chamada à Evolution,
 * guarda o arquivo no bucket e atualiza a conversa (quem responde já leu).
 */
export async function createOutgoingMessage(
  app: FastifyInstance,
  input: {
    organizationId: string;
    conversation: Conversation;
    userId: string;
    text: string | null;
    file?: OutgoingFile;
  },
): Promise<MessageRow> {
  const { organizationId, conversation, file } = input;
  const type = file ? mediaTypeOf(file.mimetype) : "text";
  const author = `user:${input.userId}` as const;
  const sentAt = new Date();

  const row = await withOrg(app.db, organizationId, async (tx) => {
    const [inserted] = await tx
      .insert(schema.messages)
      .values({
        organizationId,
        conversationId: conversation.id,
        connectionId: conversation.connectionId,
        direction: "out",
        author,
        type,
        text: input.text,
        mediaMime: file?.mimetype ?? null,
        mediaFileName: file?.fileName ?? null,
        mediaSize: file?.body.length ?? null,
        mediaStatus: file ? "pendente" : null,
        status: "enviando",
        sentAt,
      })
      .returning();
    if (!inserted) throw new Error("falha ao gravar mensagem");
    const preview = messagePreview({ type, text: input.text });
    await tx
      .update(schema.conversations)
      .set({ lastMessageAt: sentAt, lastMessagePreview: preview, unread: 0, awaitingSince: null })
      .where(eq(schema.conversations.id, conversation.id));
    await recordMessageTimeline(tx, {
      organizationId,
      contactId: conversation.contactId,
      conversationId: conversation.id,
      direction: "out",
      author,
      sentAt,
      preview,
      timeZone: await orgTimezone(tx, organizationId),
    });
    return inserted;
  });

  if (file) {
    const key = mediaKey(organizationId, row.id);
    await app.storage.putObject(key, file.body, file.mimetype);
    await withOrg(app.db, organizationId, (tx) =>
      tx
        .update(schema.messages)
        .set({ mediaKey: key, mediaStatus: "pronta" })
        .where(eq(schema.messages.id, row.id)),
    );
    row.mediaKey = key;
    row.mediaStatus = "pronta";
  }

  await publish(app, organizationId, {
    type: "message.created",
    conversationId: conversation.id,
    messageId: row.id,
    direction: "out",
  });
  return row;
}

function failureText(error: unknown): string {
  if (error instanceof EvolutionError) {
    return error.status === 404
      ? "WhatsApp desconectado ou instância não encontrada"
      : `O WhatsApp recusou o envio (HTTP ${error.status})`;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /abort|timeout/i.test(message)
    ? "O WhatsApp não respondeu a tempo"
    : message.slice(0, 300) || "Falha ao enviar";
}

/**
 * Envia pela Evolution uma mensagem já gravada como `enviando` e grava o
 * resultado: `enviada` com o waMessageId, ou `falhou` com o motivo.
 */
export async function deliverMessage(
  app: FastifyInstance,
  organizationId: string,
  messageId: string,
): Promise<MessageRow> {
  const loaded = await withOrg(app.db, organizationId, async (tx) => {
    const [row] = await tx
      .select({
        message: schema.messages,
        phone: schema.contacts.phone,
        waJid: schema.contacts.waJid,
        instanceName: schema.whatsappConnections.instanceName,
      })
      .from(schema.messages)
      .innerJoin(schema.conversations, eq(schema.conversations.id, schema.messages.conversationId))
      .innerJoin(schema.contacts, eq(schema.contacts.id, schema.conversations.contactId))
      .leftJoin(
        schema.whatsappConnections,
        eq(schema.whatsappConnections.id, schema.conversations.connectionId),
      )
      .where(eq(schema.messages.id, messageId));
    return row;
  });
  if (!loaded) throw new Error("mensagem não encontrada");
  const { message } = loaded;
  const to = loaded.phone ?? loaded.waJid;

  let result: { waMessageId: string } | { error: string };
  try {
    if (!app.evolution) throw new Error("WhatsApp não configurado no servidor");
    if (!loaded.instanceName) throw new Error("Conversa sem conexão de WhatsApp");
    if (!to) throw new Error("Contato sem número de WhatsApp");
    if (message.type === "text") {
      result = await app.evolution.sendText(loaded.instanceName, to, message.text ?? "");
    } else {
      const file = message.mediaKey ? await app.storage.getObject(message.mediaKey) : null;
      if (!file) throw new Error("Arquivo da mensagem não encontrado");
      result = await app.evolution.sendMedia(loaded.instanceName, to, {
        mediatype: mediaTypeOf(file.contentType),
        mimetype: file.contentType,
        fileName: message.mediaFileName ?? undefined,
        caption: message.text ?? undefined,
        mediaBase64: Buffer.from(file.body).toString("base64"),
      });
    }
  } catch (error) {
    result = { error: failureText(error) };
  }

  const updated = await withOrg(app.db, organizationId, async (tx) => {
    const m = schema.messages;
    if ("waMessageId" in result) {
      // O eco do envio (SEND_MESSAGE/UPSERT) pode ter virado outra linha no worker.
      if (message.connectionId) {
        await tx
          .delete(m)
          .where(
            and(
              eq(m.connectionId, message.connectionId),
              eq(m.waMessageId, result.waMessageId),
              ne(m.id, message.id),
              notLike(m.author, "user:%"),
            ),
          );
      }
      const [row] = await tx
        .update(m)
        .set({ waMessageId: result.waMessageId, status: "enviada", error: null })
        .where(eq(m.id, message.id))
        .returning();
      return row;
    }
    const [row] = await tx
      .update(m)
      .set({ status: "falhou", error: result.error })
      .where(and(eq(m.id, message.id), isNull(m.waMessageId)))
      .returning();
    if (row) return row;
    // O eco do envio chegou antes do erro (ex.: a Evolution estourou o tempo, mas enviou):
    // a mensagem saiu e fica como o worker gravou, sem "Tentar de novo" que duplicaria.
    const [sent] = await tx.select().from(m).where(eq(m.id, message.id));
    return sent;
  });
  if (!updated) throw new Error("mensagem sumiu durante o envio");

  await publish(app, organizationId, {
    type: "message.updated",
    conversationId: updated.conversationId,
    messageId: updated.id,
    status: updated.status ?? "enviada",
  });
  return updated;
}
