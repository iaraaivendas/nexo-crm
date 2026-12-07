// Só para o CLI do Better Auth gerar o schema Drizzle (npx auth generate).
import { createDb } from "@nexo/db";
import { createAuth } from "./src/auth.ts";
import { loadConfig } from "./src/config.ts";

process.env.DATABASE_URL ??= "postgres://nexo:nexo@localhost:5432/nexo";
const config = loadConfig();
export const auth = createAuth({
  db: createDb(config.databaseUrl),
  config,
  sendMail: async () => {},
});
