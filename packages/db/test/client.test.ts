import { sql } from "drizzle-orm";
import { afterAll, expect, it } from "vitest";
import { createDb } from "../src/client.ts";
import { TEST_DATABASE_URL } from "./setup.ts";

const db = createDb(TEST_DATABASE_URL);
afterAll(() => db.$client.end());

it("conecta e executa select 1", async () => {
  const result = await db.execute<{ one: number }>(sql`select 1 as one`);
  expect(result.rows[0]?.one).toBe(1);
});

it("erro de conexão ociosa (Postgres reiniciou) é registrado e não derruba o processo", async () => {
  const seen: Error[] = [];
  const other = createDb(TEST_DATABASE_URL, { onError: (error) => seen.push(error) });
  const boom = new Error("terminating connection due to administrator command");
  expect(() => other.$client.emit("error", boom)).not.toThrow();
  expect(seen).toEqual([boom]);
  await other.$client.end();

  const fallback = createDb(TEST_DATABASE_URL);
  expect(() => fallback.$client.emit("error", new Error("idle"))).not.toThrow();
  await fallback.$client.end();
});
