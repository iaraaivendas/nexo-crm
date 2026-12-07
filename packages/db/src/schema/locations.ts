import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { orgColumns } from "./common.ts";

export interface TimeRange {
  /** "HH:MM" no fuso da organização. */
  start: string;
  end: string;
}
export type Weekday = "0" | "1" | "2" | "3" | "4" | "5" | "6";
/** Dia da semana (0 = domingo) → faixas de funcionamento. Dia ausente = fechado. */
export type OpeningHours = Partial<Record<Weekday, TimeRange[]>>;

/** Unidade de atendimento da agenda. */
export const locations = pgTable(
  "locations",
  {
    ...orgColumns(),
    name: text("name").notNull(),
    address: text("address"),
    openingHours: jsonb("opening_hours").$type<OpeningHours>().notNull().default({}),
    /** Unidade removida: sai das listas e segura o histórico dos agendamentos. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [index("locations_organization_id_idx").on(t.organizationId)],
);
