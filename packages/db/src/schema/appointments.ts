import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth.ts";
import { orgColumns } from "./common.ts";
import { contacts } from "./contacts.ts";
import { locations } from "./locations.ts";
import { deals } from "./pipelines.ts";

export const APPOINTMENT_STATUSES = [
  "pre_reservado",
  "confirmado",
  "realizado",
  "nao_compareceu",
  "cancelado",
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Agendamento da agenda própria (unidade, profissional, contato e, quando há, o card). */
export const appointments = pgTable(
  "appointments",
  {
    ...orgColumns(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
    /** Membro que atende. Sem cascade: um usuário com agenda não some por engano. */
    professionalId: text("professional_id")
      .notNull()
      .references(() => user.id),
    /** Unidades só são arquivadas, nunca apagadas. */
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    durationMin: integer("duration_min").notNull(),
    subject: text("subject").notNull(),
    notes: text("notes"),
    status: text("status").$type<AppointmentStatus>().notNull().default("confirmado"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [
    index("appointments_organization_starts_idx").on(t.organizationId, t.startsAt),
    index("appointments_contact_starts_idx").on(t.contactId, t.startsAt),
    index("appointments_deal_id_idx").on(t.dealId),
    index("appointments_professional_id_idx").on(t.professionalId),
    index("appointments_location_id_idx").on(t.locationId),
  ],
);
