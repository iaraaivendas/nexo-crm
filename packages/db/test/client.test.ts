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
