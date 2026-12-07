import { basename, resolve } from "node:path";
import { sql } from "drizzle-orm";
import type { Db } from "../src/client.ts";

/** Um banco de teste por pasta do repositório (worktrees em paralelo não disputam o mesmo). */
const folder = basename(resolve(import.meta.dirname, "../../.."))
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "_");

export const TEST_DATABASE_URL =
  process.env.DATABASE_URL_TEST || `postgres://nexo:nexo@localhost:5432/nexo_test_${folder}`;

/** Esvazia todas as tabelas do schema public (só em teste). */
export async function truncateAll(db: Db): Promise<void> {
  const { rows } = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  );
  if (rows.length === 0) return;
  const list = rows.map((r) => `"public"."${r.tablename}"`).join(", ");
  await db.execute(sql.raw(`truncate ${list} restart identity cascade`));
}
