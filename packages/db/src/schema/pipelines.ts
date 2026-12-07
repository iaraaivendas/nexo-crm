import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth.ts";
import { orgColumns } from "./common.ts";
import { contacts } from "./contacts.ts";
import { conversations } from "./conversations.ts";

/** Funil. Arquivado não conta no limite do plano; o padrão recebe os cards automáticos. */
export const pipelines = pgTable(
  "pipelines",
  {
    ...orgColumns(),
    name: text("name").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    autoCreateDeals: boolean("auto_create_deals").notNull().default(false),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    index("pipelines_organization_id_idx").on(t.organizationId),
    uniqueIndex("pipelines_one_default_uq").on(t.organizationId).where(sql`${t.isDefault}`),
  ],
);

export type StageKind = "open" | "won" | "lost";

export const stages = pgTable(
  "stages",
  {
    ...orgColumns(),
    pipelineId: uuid("pipeline_id")
      .notNull()
      .references(() => pipelines.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Chave estável (ex.: `pre_reservado`), usada no mapa dos agentes. */
    key: text("key").notNull(),
    color: text("color").notNull(),
    order: integer("order").notNull(),
    kind: text("kind").$type<StageKind>().notNull().default("open"),
    isInitial: boolean("is_initial").notNull().default(false),
  },
  (t) => [
    index("stages_organization_id_idx").on(t.organizationId),
    uniqueIndex("stages_pipeline_key_uq").on(t.pipelineId, t.key),
  ],
);

export type DealOrigin = "manual" | "auto" | "agent";

/** Handoff pedido pelo agente (selo no card e na conversa). */
export interface DealHandoff {
  ativo: boolean;
  tipo: string | null;
  motivo: string | null;
  destino: string | null;
  desde: string | null;
}

/** Card do funil. */
export const deals = pgTable(
  "deals",
  {
    ...orgColumns(),
    pipelineId: uuid("pipeline_id")
      .notNull()
      .references(() => pipelines.id, { onDelete: "cascade" }),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => stages.id, { onDelete: "restrict" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    value: numeric("value", { precision: 14, scale: 2, mode: "number" }),
    assignedTo: text("assigned_to").references(() => user.id, { onDelete: "set null" }),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    fields: jsonb("fields").$type<Record<string, unknown>>().notNull().default({}),
    enteredStageAt: timestamp("entered_stage_at", { withTimezone: true }).notNull().defaultNow(),
    /** Preenchido ao entrar numa etapa de ganho ou perda. */
    closedAt: timestamp("closed_at", { withTimezone: true }),
    origin: text("origin").$type<DealOrigin>().notNull().default("manual"),
    handoff: jsonb("handoff").$type<DealHandoff | null>(),
    /** `atualizado_em` do último evento do agente aplicado: evento mais velho não regride. */
    agentUpdatedAt: timestamp("agent_updated_at", { withTimezone: true }),
    lastAgentEventId: text("last_agent_event_id"),
  },
  (t) => [
    index("deals_organization_id_idx").on(t.organizationId),
    index("deals_pipeline_stage_idx").on(t.pipelineId, t.stageId),
    index("deals_stage_id_idx").on(t.stageId),
    index("deals_contact_id_idx").on(t.contactId),
    index("deals_conversation_id_idx").on(t.conversationId),
    index("deals_assigned_to_idx").on(t.assignedTo),
  ],
);
