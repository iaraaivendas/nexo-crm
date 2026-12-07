import { createDb } from "@nexo/db";
import { buildApp } from "./app.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig();
const db = createDb(config.databaseUrl);
const app = await buildApp({ db, config }, { logger: true, trustProxy: true });

const port = Number(process.env.PORT ?? 3000);
try {
  await app.listen({ port, host: "0.0.0.0" });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
