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
import { agents } from "./agents.ts";
import { orgColumns } from "./common.ts";
import { conversations } from "./conversations.ts";

/** O que a equipe fez na conversa: assumiu (a Ana se cala) ou devolveu para a Ana. */
export type AgentNoticeAction = "assumida" | "devolvida";

/**
 * - pendente: gravado com o clique, esperando o worker;
 * - enviando: o worker está chamando o webhook do n8n;
 * - entregue: o n8n respondeu 2xx;
 * - falhou: não chegou, o worker tenta de novo em `nextAttemptAt`;
 * - sem_telefone: o contato não tem número, não dá para avisar a Ana;
 * - sem_ligacao: o agente ficou sem webhook ou foi desativado.
 */
export type AgentNoticeStatus =
  | "pendente"
  | "enviando"
  | "entregue"
  | "falhou"
  | "sem_telefone"
  | "sem_ligacao";

/**
 * Aviso ao n8n de que a equipe assumiu ou devolveu a conversa (entrega de 28/12/2026).
 * Uma linha por conversa: cada clique troca o aviso e o `eventId`, e só o mais novo vale.
 */
export const agentNotices = pgTable(
  "agent_notices",
  {
    ...orgColumns(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    action: text("action").$type<AgentNoticeAction>().notNull(),
    /** `event_id` do aviso: o n8n ignora o repetido. */
    eventId: uuid("event_id").notNull(),
    /** Telefone E.164 do contato no momento do clique. */
    phone: text("phone"),
    /** `em` do aviso: o n8n ignora o mais velho que o último aplicado. */
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull(),
    requestedBy: text("requested_by"),
    requestedByName: text("requested_by_name"),
    /** O aviso é a renovação automática do silêncio, não um clique. */
    renewal: boolean("renewal").notNull().default(false),
    status: text("status").$type<AgentNoticeStatus>().notNull().default("pendente"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    lastError: text("last_error"),
    /** Quando renovar o silêncio (assumida entregue). A Ana volta sozinha depois de 48 h. */
    renewAt: timestamp("renew_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("agent_notices_conversation_id_key").on(t.conversationId),
    index("agent_notices_organization_id_idx").on(t.organizationId),
    index("agent_notices_agent_id_idx").on(t.agentId),
    index("agent_notices_due_idx").on(t.status, t.nextAttemptAt),
  ],
);

export type AgentNotice = typeof agentNotices.$inferSelect;
