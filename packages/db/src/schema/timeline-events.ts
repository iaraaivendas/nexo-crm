import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { orgColumns } from "./common.ts";
import { contacts } from "./contacts.ts";

export type TimelineType = "mensagem" | "etapa" | "agendamento" | "atribuicao" | "edicao" | "sync";

/** Linha do tempo do contato; alimenta a ficha e os painéis. */
export const timelineEvents = pgTable(
  "timeline_events",
  {
    ...orgColumns(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    /** Card do funil; a FK entra com a tabela deals. */
    dealId: uuid("deal_id"),
    type: text("type").$type<TimelineType>().notNull(),
    /** `user:<id>` | `agent:<id>` | `contact` | `team_phone` | `system` */
    author: text("author").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    /** Agrupa eventos que viram um só (mensagens: um resumo por conversa e dia). */
    dedupeKey: text("dedupe_key"),
  },
  (t) => [
    index("timeline_events_organization_id_idx").on(t.organizationId),
    index("timeline_events_contact_occurred_idx").on(t.contactId, t.occurredAt.desc()),
    uniqueIndex("timeline_events_org_dedupe_uq").on(t.organizationId, t.dedupeKey),
  ],
);
