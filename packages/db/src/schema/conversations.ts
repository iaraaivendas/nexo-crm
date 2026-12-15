import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth.ts";
import { orgColumns } from "./common.ts";
import { contacts } from "./contacts.ts";
import { whatsappConnections } from "./whatsapp-connections.ts";

export type ConversationStatus = "aberta" | "resolvida";

/** Uma conversa por contato e conexão; resolvida reabre quando o contato escreve. */
export const conversations = pgTable(
  "conversations",
  {
    ...orgColumns(),
    connectionId: uuid("connection_id").references(() => whatsappConnections.id, {
      onDelete: "set null",
    }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    status: text("status").$type<ConversationStatus>().notNull().default("aberta"),
    /** Marcação de responsável; todo o time vê todas as conversas. */
    assignedTo: text("assigned_to").references(() => user.id, { onDelete: "set null" }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    lastMessagePreview: text("last_message_preview"),
    /** Mensagens do contato ainda não vistas pela equipe. */
    unread: integer("unread").notNull().default(0),
    /** Desde quando o contato espera resposta (última mensagem é dele); nulo depois que alguém responde. */
    awaitingSince: timestamp("awaiting_since", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    /**
     * Alguém da equipe assumiu a conversa ("Assumir conversa"): a Ana fica pausada neste
     * contato até alguém devolver, e os eventos dela não religam `aiHandling`.
     */
    aiPaused: boolean("ai_paused").notNull().default(false),
    /** A Ana está conduzindo: resposta pela caixa bloqueada (preenchido pela API de agentes). */
    aiHandling: boolean("ai_handling").notNull().default(false),
  },
  (t) => [
    index("conversations_organization_id_idx").on(t.organizationId),
    index("conversations_org_last_message_idx").on(t.organizationId, t.lastMessageAt.desc()),
    index("conversations_assigned_to_idx").on(t.assignedTo),
    index("conversations_connection_id_idx").on(t.connectionId),
    uniqueIndex("conversations_contact_connection_uq").on(t.contactId, t.connectionId),
  ],
);
