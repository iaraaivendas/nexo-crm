import { index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { orgColumns } from "./common.ts";

export type ConnectionStatus = "connected" | "disconnected" | "connecting";

export const whatsappConnections = pgTable(
  "whatsapp_connections",
  {
    ...orgColumns(),
    /** Nome da instância na Evolution (único na plataforma). */
    instanceName: text("instance_name").notNull(),
    phone: text("phone"),
    profileName: text("profile_name"),
    status: text("status").$type<ConnectionStatus>().notNull().default("disconnected"),
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    /** apikey da instância cifrada (AES-256-GCM); nunca sai da API. */
    apikeyEncrypted: text("apikey_encrypted"),
  },
  (t) => [
    index("whatsapp_connections_organization_id_idx").on(t.organizationId),
    uniqueIndex("whatsapp_connections_instance_name_uq").on(t.instanceName),
  ],
);
