import { createDb } from "@nexo/db";
import { buildApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { loggerOptions } from "./logger.ts";
import { createQueues } from "./queues.ts";
import { createRealtimeHub } from "./realtime/hub.ts";

const config = loadConfig();
const db = createDb(config.databaseUrl);
const queues = config.redisUrl ? createQueues(config.redisUrl) : null;
const realtime = config.redisUrl ? createRealtimeHub(config.redisUrl) : null;
const app = await buildApp(
  { db, config, queues, realtime },
  { logger: loggerOptions, trustProxy: true },
);
app.addHook("onClose", async () => {
  await queues?.close();
  await realtime?.close();
  await db.$client.end();
});

const port = Number(process.env.PORT ?? 3000);
try {
  await app.listen({ port, host: "0.0.0.0" });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
