import { index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { orgColumns } from "./common.ts";

export type ConnectionStatus = "connected" | "disconnected" | "connecting";

/** Quem fala com o WhatsApp por trás da conexão. */
export type WhatsappProvider = "evolution" | "uazapi" | "meta";

export const whatsappConnections = pgTable(
  "whatsapp_connections",
  {
    ...orgColumns(),
    /** Nome da instância no provedor (Evolution ou Uazapi); único na plataforma. */
    instanceName: text("instance_name").notNull(),
    phone: text("phone"),
    profileName: text("profile_name"),
    status: text("status").$type<ConnectionStatus>().notNull().default("disconnected"),
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    /** apikey da instância cifrada (AES-256-GCM); nunca sai da API. */
    apikeyEncrypted: text("apikey_encrypted"),
    provider: text("provider").$type<WhatsappProvider>().notNull().default("evolution"),
    /** Credencial da instância fora da Evolution (token da Uazapi) cifrada; nunca sai da API. */
    credentialsEncrypted: text("credentials_encrypted"),
    /** Segredo da URL do webhook cifrado; nunca sai da API. */
    webhookSecretEncrypted: text("webhook_secret_encrypted"),
  },
  (t) => [
    index("whatsapp_connections_organization_id_idx").on(t.organizationId),
    uniqueIndex("whatsapp_connections_instance_name_uq").on(t.instanceName),
  ],
);
