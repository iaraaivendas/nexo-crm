import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { orgColumns } from "./common.ts";
import { conversations } from "./conversations.ts";
import { whatsappConnections } from "./whatsapp-connections.ts";

export type MessageDirection = "in" | "out";
export type MessageType =
  | "text"
  | "image"
  | "audio"
  | "video"
  | "document"
  | "sticker"
  | "location"
  | "contact"
  | "other";
export type MessageStatus = "enviando" | "enviada" | "entregue" | "lida" | "falhou";
export type MediaStatus = "pendente" | "pronta" | "falhou";
/** `contact` | `user:<id>` | `agent:<id>` | `team_phone` */
export type MessageAuthor = "contact" | "team_phone" | `user:${string}` | `agent:${string}`;

export const messages = pgTable(
  "messages",
  {
    ...orgColumns(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").references(() => whatsappConnections.id, {
      onDelete: "set null",
    }),
    /** Id da mensagem no WhatsApp; nulo enquanto o envio pelo CRM não volta da Evolution. */
    waMessageId: text("wa_message_id"),
    direction: text("direction").$type<MessageDirection>().notNull(),
    author: text("author").$type<MessageAuthor>().notNull(),
    type: text("type").$type<MessageType>().notNull(),
    text: text("text"),
    mediaKey: text("media_key"),
    mediaMime: text("media_mime"),
    mediaSize: integer("media_size"),
    mediaFileName: text("media_file_name"),
    mediaStatus: text("media_status").$type<MediaStatus>(),
    /** Dados de exibição: localização (lat/lng), contatos compartilhados. */
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    /** Só para mensagens que saem; entrada fica nula. */
    status: text("status").$type<MessageStatus>(),
    error: text("error"),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
    /** Payload do provedor (Evolution ou Uazapi) sem base64 e sem credenciais. */
    raw: jsonb("raw"),
  },
  (t) => [
    index("messages_organization_id_idx").on(t.organizationId),
    index("messages_conversation_sent_idx").on(t.conversationId, t.sentAt.desc()),
    uniqueIndex("messages_connection_wa_id_uq").on(t.connectionId, t.waMessageId),
    // Envios presos em "enviando" (varredura do worker).
    index("messages_sending_idx").on(t.updatedAt).where(sql`${t.status} = 'enviando'`),
  ],
);
