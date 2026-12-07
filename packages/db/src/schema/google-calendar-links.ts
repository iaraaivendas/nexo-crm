import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth.ts";
import { orgColumns } from "./common.ts";

/** Conta Google de um membro, nesta organização (tokens cifrados com APP_ENCRYPTION_KEY). */
export const googleCalendarLinks = pgTable(
  "google_calendar_links",
  {
    ...orgColumns(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** E-mail da conta Google (id do calendário principal). */
    email: text("email").notNull(),
    accessTokenEncrypted: text("access_token_encrypted").notNull(),
    refreshTokenEncrypted: text("refresh_token_encrypted").notNull(),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }).notNull(),
    scope: text("scope").notNull().default(""),
    /** Calendário onde os agendamentos viram eventos. */
    calendarId: text("calendar_id").notNull().default("primary"),
    calendarName: text("calendar_name"),
    /** Leitura incremental dos eventos (Task 29). */
    syncToken: text("sync_token"),
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastError: text("last_error"),
  },
  (t) => [
    index("google_calendar_links_organization_id_idx").on(t.organizationId),
    uniqueIndex("google_calendar_links_org_user_uq").on(t.organizationId, t.userId),
  ],
);

/** Eventos do Google do profissional: blocos "Google" somente leitura na agenda. */
export const googleEventsCache = pgTable(
  "google_events_cache",
  {
    ...orgColumns(),
    linkId: uuid("link_id")
      .notNull()
      .references(() => googleCalendarLinks.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    googleEventId: text("google_event_id").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    title: text("title").notNull().default(""),
  },
  (t) => [
    index("google_events_cache_org_starts_idx").on(t.organizationId, t.startsAt),
    index("google_events_cache_user_id_idx").on(t.userId),
    uniqueIndex("google_events_cache_link_event_uq").on(t.linkId, t.googleEventId),
  ],
);
