import { text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organization } from "./auth.ts";

/** Colunas de toda tabela de negócio: id, organização e datas. */
export const orgColumns = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});
