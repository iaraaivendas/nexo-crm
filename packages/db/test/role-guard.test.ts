import { afterAll, expect, it } from "vitest";
import { assertRlsEnforced, createDb } from "../src/index.ts";
import { TEST_DATABASE_URL } from "./setup.ts";

const app = createDb(TEST_DATABASE_URL);
// Superusuário local e do CI (docker-compose.yml e ci.yml): postgres/postgres.
const superUrl = new URL(TEST_DATABASE_URL);
superUrl.username = "postgres";
superUrl.password = "postgres";
superUrl.pathname = "/postgres";
const admin = createDb(superUrl.toString());
afterAll(async () => {
  await app.$client.end();
  await admin.$client.end();
});

it("o papel do app (sem superusuário e sem BYPASSRLS) pode partir", async () => {
  await expect(assertRlsEnforced(app)).resolves.toBeUndefined();
});

it("papel que ignora RLS (superusuário) é recusado na partida", async () => {
  await expect(assertRlsEnforced(admin)).rejects.toThrow(/ignora o RLS/);
});
