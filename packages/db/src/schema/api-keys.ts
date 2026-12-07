import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { agents } from "./agents.ts";
import { orgColumns } from "./common.ts";

/** Chave da API de agentes. Guardamos só o hash (sha256) e o prefixo para exibir. */
export const apiKeys = pgTable(
  "api_keys",
  {
    ...orgColumns(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    /** 12 primeiros caracteres (`nexo_` + 7), para reconhecer a chave na tela. */
    prefix: text("prefix").notNull(),
    hash: text("hash").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    index("api_keys_organization_id_idx").on(t.organizationId),
    index("api_keys_agent_id_idx").on(t.agentId),
    uniqueIndex("api_keys_hash_uq").on(t.hash),
  ],
);
