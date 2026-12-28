import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { orgColumns } from "./common.ts";
import { whatsappConnections } from "./whatsapp-connections.ts";

export type WebhookSource = "evolution" | "agent_api" | "uazapi";

/** Tudo que chega de fora, gravado bruto antes de qualquer regra. Base do reprocessamento. */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    ...orgColumns(),
    source: text("source").$type<WebhookSource>().notNull(),
    connectionId: uuid("connection_id").references(() => whatsappConnections.id, {
      onDelete: "set null",
    }),
    agentId: uuid("agent_id"),
    event: text("event").notNull(),
    instance: text("instance"),
    payload: jsonb("payload").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
  },
  (t) => [
    index("webhook_events_organization_id_idx").on(t.organizationId),
    index("webhook_events_connection_id_idx").on(t.connectionId),
    index("webhook_events_received_at_idx").on(t.receivedAt),
    index("webhook_events_agent_id_idx").on(t.agentId),
    // Só os ainda não processados: varredura do worker e contagem da tela Saúde.
    index("webhook_events_pending_idx")
      .on(t.receivedAt)
      .where(sql`${t.processedAt} is null and ${t.error} is null`),
  ],
);
