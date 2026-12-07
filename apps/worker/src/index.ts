import { createDb } from "@nexo/db";
import { type EventJob, QUEUE_NAMES } from "@nexo/shared";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { processEvolutionEvent } from "./evolution/process-event.ts";
import { createPublisher } from "./publish.ts";

const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
if (!databaseUrl || !redisUrl) throw new Error("DATABASE_URL e REDIS_URL são obrigatórias");

const db = createDb(databaseUrl);
const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
const publisher = new Redis(redisUrl);
const publish = createPublisher(publisher);

// Concorrência 1: eventos da Evolution processados na ordem em que chegaram.
const evolutionWorker = new Worker<EventJob>(
  QUEUE_NAMES.evolutionEvents,
  (job) => processEvolutionEvent({ db, publish }, job.data.eventId),
  { connection, prefix: "nexo", concurrency: 1 },
);

evolutionWorker.on("failed", (job, error) => {
  console.error(`[worker] job ${job?.id} falhou`, error);
});

console.log("Nexo worker iniciado");

async function shutdown() {
  await evolutionWorker.close();
  publisher.disconnect();
  connection.disconnect();
  await db.$client.end();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
