import { createDb, DEV_ENCRYPTION_KEY } from "@nexo/db";
import { createEvolutionClient } from "@nexo/evolution";
import { type EventJob, type MediaJob, QUEUE_NAMES } from "@nexo/shared";
import { createStorage, storageConfigFromEnv } from "@nexo/storage";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { applyAgentLeadEvent } from "./agent/apply-lead-event.ts";
import { processEvolutionEvent } from "./evolution/process-event.ts";
import { downloadMedia, markMediaFailed } from "./media/download.ts";
import { createPublisher } from "./publish.ts";

const env = process.env;
const isProduction = env.NODE_ENV === "production";
const databaseUrl = env.DATABASE_URL;
const redisUrl = env.REDIS_URL;
if (!databaseUrl || !redisUrl) throw new Error("DATABASE_URL e REDIS_URL são obrigatórias");
const encryptionKey = env.APP_ENCRYPTION_KEY || (isProduction ? null : DEV_ENCRYPTION_KEY);
if (!encryptionKey) throw new Error("APP_ENCRYPTION_KEY é obrigatória em produção");

const db = createDb(databaseUrl);
const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
const publisher = new Redis(redisUrl);
const publish = createPublisher(publisher);
const storage = createStorage(storageConfigFromEnv(env), {
  encryptionKey,
  publicBaseUrl: env.BETTER_AUTH_URL || "http://localhost:5173",
});
const evolution =
  env.EVOLUTION_BASE_URL && env.EVOLUTION_GLOBAL_APIKEY
    ? createEvolutionClient({
        baseUrl: env.EVOLUTION_BASE_URL,
        apiKey: env.EVOLUTION_GLOBAL_APIKEY,
      })
    : null;

const MEDIA_ATTEMPTS = 5;
const mediaQueue = new Queue<MediaJob>(QUEUE_NAMES.mediaDownload, {
  connection,
  prefix: "nexo",
  defaultJobOptions: {
    attempts: MEDIA_ATTEMPTS,
    backoff: { type: "exponential", delay: 5_000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  },
});

// Concorrência 1: eventos da Evolution processados na ordem em que chegaram.
const evolutionWorker = new Worker<EventJob>(
  QUEUE_NAMES.evolutionEvents,
  (job) =>
    processEvolutionEvent(
      {
        db,
        publish,
        enqueueMedia: async (media) => {
          await mediaQueue.add("download", media, { jobId: media.messageId });
        },
      },
      job.data.eventId,
    ),
  { connection, prefix: "nexo", concurrency: 1 },
);

// Concorrência 1: eventos dos agentes aplicados na ordem de chegada.
const agentWorker = new Worker<EventJob>(
  QUEUE_NAMES.agentEvents,
  (job) => applyAgentLeadEvent({ db, publish }, job.data.eventId),
  { connection, prefix: "nexo", concurrency: 1 },
);

const mediaWorker = new Worker<MediaJob>(
  QUEUE_NAMES.mediaDownload,
  async (job) => {
    if (!evolution) throw new Error("EVOLUTION_BASE_URL/EVOLUTION_GLOBAL_APIKEY não definidas");
    await downloadMedia({ db, evolution, storage, publish }, job.data);
  },
  { connection, prefix: "nexo", concurrency: 3 },
);

evolutionWorker.on("failed", (job, error) => {
  console.error(`[worker] evento ${job?.id} falhou`, error);
});
agentWorker.on("failed", (job, error) => {
  console.error(`[worker] evento de agente ${job?.id} falhou`, error);
});
mediaWorker.on("failed", (job, error) => {
  console.error(`[worker] mídia ${job?.id} falhou (tentativa ${job?.attemptsMade})`, error);
  if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
    markMediaFailed({ db, publish }, job.data).catch((e) =>
      console.error("[worker] não marcou mídia como falha", e),
    );
  }
});

console.log(`Nexo worker iniciado (armazenamento: ${storage.driver})`);

async function shutdown() {
  await Promise.all([evolutionWorker.close(), agentWorker.close(), mediaWorker.close()]);
  await mediaQueue.close();
  publisher.disconnect();
  connection.disconnect();
  await db.$client.end();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
