import {
  assertRlsEnforced,
  createCipher,
  createDb,
  DEV_ENCRYPTION_KEY,
  type WebhookSource,
} from "@nexo/db";
import { createEvolutionClient } from "@nexo/evolution";
import { createGoogleClient } from "@nexo/google";
import {
  type EventJob,
  type GooglePollJob,
  type GoogleSyncJob,
  type MediaJob,
  QUEUE_NAMES,
} from "@nexo/shared";
import { createStorage, storageConfigFromEnv } from "@nexo/storage";
import { createUazapiClient, uazapiWebhookUrl } from "@nexo/uazapi";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { applyAgentLeadEvent } from "./agent/apply-lead-event.ts";
import { deliverAgentNotices } from "./agent/deliver-notices.ts";
import { processEvolutionEvent } from "./evolution/process-event.ts";
import { pollGoogleEvents } from "./google/poll-events.ts";
import { syncAppointment } from "./google/sync-appointment.ts";
import { checkConnectionStates } from "./maintenance/connection-state.ts";
import { failStuckSends, requeueEvent, requeueStuckEvents } from "./maintenance/sweep.ts";
import { downloadMedia, markMediaFailed } from "./media/download.ts";
import { createPublisher } from "./publish.ts";
import { processUazapiEvent } from "./uazapi/handlers.ts";

const env = process.env;
const isProduction = env.NODE_ENV === "production";
const databaseUrl = env.DATABASE_URL;
const redisUrl = env.REDIS_URL;
if (!databaseUrl || !redisUrl) throw new Error("DATABASE_URL e REDIS_URL são obrigatórias");
const encryptionKey = env.APP_ENCRYPTION_KEY || (isProduction ? null : DEV_ENCRYPTION_KEY);
if (!encryptionKey) throw new Error("APP_ENCRYPTION_KEY é obrigatória em produção");

const db = createDb(databaseUrl);
// Superusuário ou BYPASSRLS ignoraria o isolamento entre organizações: não parte.
await assertRlsEnforced(db);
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
// Baixa mídia e confere o estado e o aviso das conexões: usa o token de cada instância, então não
// precisa do token de administrador.
const uazapi = env.UAZAPI_BASE_URL ? createUazapiClient({ baseUrl: env.UAZAPI_BASE_URL }) : null;
// A mesma base pública da API: a conferência monta a URL do aviso igual à que a API gravou na Uazapi.
const publicWebhookBase = env.PUBLIC_WEBHOOK_BASE_URL || null;
const webhookUrl = (connectionId: string, secret: string) =>
  publicWebhookBase ? uazapiWebhookUrl(publicWebhookBase, connectionId, secret) : null;

const cipher = createCipher(encryptionKey);
const google =
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? createGoogleClient({
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        redirectUri:
          env.GOOGLE_REDIRECT_URI ||
          `${env.BETTER_AUTH_URL || "http://localhost:5173"}/api/org/google/callback`,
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

const enqueueMedia = async (media: MediaJob) => {
  await mediaQueue.add("download", media, { jobId: media.messageId });
};

// Concorrência 1: eventos da Evolution processados na ordem em que chegaram.
const evolutionWorker = new Worker<EventJob>(
  QUEUE_NAMES.evolutionEvents,
  (job) => processEvolutionEvent({ db, publish, enqueueMedia }, job.data.eventId),
  { connection, prefix: "nexo", concurrency: 1 },
);

// Concorrência 1: eventos da Uazapi, também na ordem em que chegaram. Não precisa do cliente
// da Evolution: o que o aviso traz já basta para gravar a mensagem.
const uazapiWorker = new Worker<EventJob>(
  QUEUE_NAMES.uazapiEvents,
  (job) => processUazapiEvent({ db, publish, enqueueMedia }, job.data.eventId),
  { connection, prefix: "nexo", concurrency: 1 },
);

// Concorrência 1: eventos dos agentes aplicados na ordem de chegada.
const agentWorker = new Worker<EventJob>(
  QUEUE_NAMES.agentEvents,
  (job) => applyAgentLeadEvent({ db, publish }, job.data.eventId),
  { connection, prefix: "nexo", concurrency: 1 },
);

// Roda sempre que há armazenamento. A Evolution e a Uazapi são opcionais: a mídia de uma conexão
// cujo provedor não está configurado lança e o BullMQ tenta de novo.
const mediaWorker = new Worker<MediaJob>(
  QUEUE_NAMES.mediaDownload,
  (job) => downloadMedia({ db, evolution, uazapi, cipher, storage, publish }, job.data),
  { connection, prefix: "nexo", concurrency: 3 },
);

// Concorrência 1: dois jobs do mesmo agendamento nunca criam dois eventos no Google.
// Retentativa (5×, exponencial) vem das opções da fila na API.
const googleSyncWorker = new Worker<GoogleSyncJob>(
  QUEUE_NAMES.googleSync,
  (job) => syncAppointment({ db, google, cipher, publish }, job.data),
  { connection, prefix: "nexo", concurrency: 1 },
);
const googlePollWorker = new Worker<GooglePollJob>(
  QUEUE_NAMES.googlePoll,
  (job) => pollGoogleEvents({ db, google, cipher }, job.data.linkId),
  { connection, prefix: "nexo", concurrency: 1 },
);
const googlePollQueue = new Queue<GooglePollJob>(QUEUE_NAMES.googlePoll, {
  connection,
  prefix: "nexo",
});
if (google) {
  // Blocos "Google" da agenda: todos os vínculos a cada 5 minutos.
  googlePollQueue
    .upsertJobScheduler(
      "google-poll-all",
      { every: 5 * 60_000 },
      { name: "poll", data: {}, opts: { removeOnComplete: 100, removeOnFail: 500 } },
    )
    .catch((error) => console.error("[worker] não agendou a leitura do Google", error));
}

// Concorrência 1: avisos de Assumir/Devolver ao n8n. O aviso mora no banco (gravado junto com o
// clique); a fila só acorda a entrega. A cada 5 s pega os que estão na hora (novos, novas
// tentativas e renovações do silêncio); a API também acorda a fila logo depois do clique.
const agentNoticesQueue = new Queue(QUEUE_NAMES.agentNotices, { connection, prefix: "nexo" });
const agentNoticesWorker = new Worker(
  QUEUE_NAMES.agentNotices,
  async () => {
    const { delivered, failed } = await deliverAgentNotices({ db, cipher, publish });
    if (delivered || failed) {
      console.log(`[worker] avisos ao n8n: ${delivered} entregue(s), ${failed} com falha`);
    }
  },
  { connection, prefix: "nexo", concurrency: 1 },
);
agentNoticesQueue
  .upsertJobScheduler(
    "agent-notices",
    { every: 5_000 },
    { name: "deliver", data: {}, opts: { removeOnComplete: true, removeOnFail: 100 } },
  )
  .catch((error) => console.error("[worker] não agendou a entrega dos avisos ao n8n", error));
agentNoticesWorker.on("failed", (_job, error) => {
  console.error("[worker] entrega dos avisos ao n8n falhou", error);
});

evolutionWorker.on("failed", (job, error) => {
  console.error(`[worker] evento ${job?.id} falhou`, error);
});
uazapiWorker.on("failed", (job, error) => {
  console.error(`[worker] evento da Uazapi ${job?.id} falhou`, error);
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

// Manutenção: a cada minuto, devolve à fila os eventos que ficaram sem job e marca como
// falhos os envios presos em "enviando"; a cada 3 min, confere o estado das conexões na
// Evolution e na Uazapi (o aviso "WhatsApp desconectado" não depende só do webhook chegar) e
// religa o aviso que a Uazapi tenha desligado.
const MAINTENANCE_QUEUE = "maintenance";
const eventQueueOptions = {
  connection,
  prefix: "nexo",
  // As mesmas da API (apps/api/src/queues.ts).
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: 1_000,
    removeOnFail: 5_000,
  },
};
const eventQueues: Record<WebhookSource, Queue<EventJob>> = {
  evolution: new Queue<EventJob>(QUEUE_NAMES.evolutionEvents, eventQueueOptions),
  agent_api: new Queue<EventJob>(QUEUE_NAMES.agentEvents, eventQueueOptions),
  uazapi: new Queue<EventJob>(QUEUE_NAMES.uazapiEvents, eventQueueOptions),
};
const maintenanceQueue = new Queue(MAINTENANCE_QUEUE, { connection, prefix: "nexo" });
const maintenanceWorker = new Worker(
  MAINTENANCE_QUEUE,
  async (job) => {
    if (job.name === "sweep") {
      const requeued = await requeueStuckEvents({
        db,
        enqueue: (event) => requeueEvent(eventQueues[event.source], event.id),
      });
      const failed = await failStuckSends({ db, publish });
      if (requeued || failed) {
        console.log(
          `[worker] varredura: ${requeued} evento(s) devolvido(s) à fila, ${failed} envio(s) preso(s) marcado(s) como falha`,
        );
      }
    } else if (job.name === "connection-state" && (evolution || uazapi)) {
      const changed = await checkConnectionStates({
        db,
        publish,
        cipher,
        evolution,
        uazapi,
        webhookUrl,
      });
      if (changed) {
        console.log(`[worker] estado de ${changed} conexão(ões) corrigido pelo provedor`);
      }
    }
  },
  { connection, prefix: "nexo", concurrency: 1 },
);
const scheduled = { removeOnComplete: 100, removeOnFail: 500 };
maintenanceQueue
  .upsertJobScheduler("sweep", { every: 60_000 }, { name: "sweep", data: {}, opts: scheduled })
  .catch((error) => console.error("[worker] não agendou a varredura", error));
if (evolution || uazapi) {
  maintenanceQueue
    .upsertJobScheduler(
      "connection-state",
      { every: 3 * 60_000 },
      { name: "connection-state", data: {}, opts: scheduled },
    )
    .catch((error) => console.error("[worker] não agendou a conferência das conexões", error));
}
maintenanceWorker.on("failed", (job, error) => {
  console.error(`[worker] manutenção ${job?.name} falhou`, error);
});

googleSyncWorker.on("failed", (job, error) => {
  console.error(`[worker] Google: agendamento ${job?.data.appointmentId} falhou`, error.message);
});
googlePollWorker.on("failed", (_job, error) => {
  console.error("[worker] leitura do Google falhou", error);
});

console.log(
  `Nexo worker iniciado (armazenamento: ${storage.driver}; Google: ${google ? "ligado" : "desligado"}; Uazapi: ${uazapi ? "ligada" : "desligada"})`,
);

async function shutdown() {
  await Promise.all([
    evolutionWorker.close(),
    uazapiWorker.close(),
    agentWorker.close(),
    mediaWorker.close(),
    googleSyncWorker.close(),
    googlePollWorker.close(),
    maintenanceWorker.close(),
    agentNoticesWorker.close(),
  ]);
  await Promise.all([
    mediaQueue.close(),
    googlePollQueue.close(),
    maintenanceQueue.close(),
    agentNoticesQueue.close(),
    eventQueues.evolution.close(),
    eventQueues.agent_api.close(),
    eventQueues.uazapi.close(),
  ]);
  publisher.disconnect();
  connection.disconnect();
  await db.$client.end();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
