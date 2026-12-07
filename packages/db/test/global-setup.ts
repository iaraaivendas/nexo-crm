import pg from "pg";
import { runMigrations } from "../src/migrate.ts";
import { TEST_DATABASE_URL } from "./setup.ts";

/** Cria o banco de teste se não existir e aplica as migrations. */
export default async function setup(): Promise<void> {
  const url = new URL(TEST_DATABASE_URL);
  const dbName = url.pathname.slice(1);
  url.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  const exists = await admin.query("select 1 from pg_database where datname = $1", [dbName]);
  if (exists.rowCount === 0) {
    try {
      await admin.query(`create database "${dbName}"`);
    } catch (error) {
      // Outro processo de teste criou ao mesmo tempo: tudo bem.
      const code = (error as { code?: string }).code;
      if (code !== "42P04" && code !== "23505") throw error;
    }
  }
  await admin.end();
  await runMigrations(TEST_DATABASE_URL);
}
