import { assertRlsEnforced, createDb } from "@nexo/db";
import { buildApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { installShutdown } from "./lib/shutdown.ts";
import { loggerOptions } from "./logger.ts";
import { createQueues } from "./queues.ts";
import { createRealtimeHub } from "./realtime/hub.ts";
import { testLockLogLine } from "./whatsapp/sender.ts";

const config = loadConfig();
const db = createDb(config.databaseUrl);
// Superusuário ou BYPASSRLS ignoraria o isolamento entre organizações: não parte.
await assertRlsEnforced(db);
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
  app.log.info(testLockLogLine(config.whatsappTestAllowlist));
  installShutdown(app);
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
