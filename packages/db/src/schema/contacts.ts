import { sql } from "drizzle-orm";
import { boolean, index, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { orgColumns } from "./common.ts";

export const contacts = pgTable(
  "contacts",
  {
    ...orgColumns(),
    name: text("name").notNull(),
    /** E.164, ex.: +5551996233390 (normalizePhone). Nulo só para contato que chegou por @lid sem número. */
    phone: text("phone"),
    waJid: text("wa_jid"),
    email: text("email"),
    avatarUrl: text("avatar_url"),
    origin: text("origin"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    fields: jsonb("fields").$type<Record<string, unknown>>().notNull().default({}),
    optIn: boolean("opt_in"),
    notes: text("notes"),
  },
  (t) => [
    index("contacts_organization_id_idx").on(t.organizationId),
    uniqueIndex("contacts_organization_phone_uq").on(t.organizationId, t.phone),
    uniqueIndex("contacts_organization_wa_jid_uq")
      .on(t.organizationId, t.waJid)
      .where(sql`${t.phone} is null`),
  ],
);
