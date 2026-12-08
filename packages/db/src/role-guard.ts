import { sql } from "drizzle-orm";
import type { Db } from "./client.ts";

/**
 * O isolamento entre organizações depende do RLS. Superusuário ou papel com BYPASSRLS ignora as
 * políticas: a API e o worker se recusam a partir com um papel assim.
 */
export async function assertRlsEnforced(db: Db): Promise<void> {
  const result = await db.execute<{ role: string; rolsuper: boolean; rolbypassrls: boolean }>(
    sql`select current_user as role, rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
  );
  const row = result.rows[0];
  if (!row || row.rolsuper || row.rolbypassrls) {
    throw new Error(
      `O papel do banco "${row?.role ?? "?"}" ignora o RLS (superusuário ou BYPASSRLS). ` +
        "Use o papel do app (nexo), sem superusuário, em DATABASE_URL.",
    );
  }
}
