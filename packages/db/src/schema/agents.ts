import { boolean, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { orgColumns } from "./common.ts";
import { pipelines } from "./pipelines.ts";

/**
 * Agente externo (ex.: Ana no n8n) que fala com o CRM pela API de agentes.
 * Autor das mensagens que ele envia: `agent:<id>`. Escrita: superadmin.
 */
export const agents = pgTable(
  "agents",
  {
    ...orgColumns(),
    name: text("name").notNull(),
    /** Pipeline alvo dos eventos do agente. */
    pipelineId: uuid("pipeline_id").references(() => pipelines.id, { onDelete: "set null" }),
    /** status_funil do agente → stage.key do pipeline. */
    stageMap: jsonb("stage_map").$type<Record<string, string>>().notNull().default({}),
    /** campo do evento → campo do card. */
    fieldMap: jsonb("field_map").$type<Record<string, string>>().notNull().default({}),
    active: boolean("active").notNull().default(true),
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    lastError: text("last_error"),
    /**
     * Webhook do n8n que recebe "conversa assumida/devolvida" (só https). O segredo é gerado
     * pelo Nexo, mostrado uma vez e guardado cifrado (AES-256-GCM).
     */
    webhookUrl: text("webhook_url"),
    webhookSecretEncrypted: text("webhook_secret_encrypted"),
  },
  (t) => [
    index("agents_organization_id_idx").on(t.organizationId),
    index("agents_pipeline_id_idx").on(t.pipelineId),
  ],
);
