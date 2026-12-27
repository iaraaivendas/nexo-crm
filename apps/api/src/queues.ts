import { type EventJob, type GooglePollJob, type GoogleSyncJob, QUEUE_NAMES } from "@nexo/shared";
import { Queue } from "bullmq";
import { Redis } from "ioredis";

export interface Queues {
  evolutionEvents: Queue<EventJob>;
  uazapiEvents: Queue<EventJob>;
  agentEvents: Queue<EventJob>;
  mediaDownload: Queue<EventJob>;
  googleSync: Queue<GoogleSyncJob>;
  googlePoll: Queue<GooglePollJob>;
  /** Só acorda a entrega dos avisos ao n8n: o aviso em si mora no banco. */
  agentNotices: Queue;
  close(): Promise<void>;
}

export function createQueues(redisUrl: string, prefix = "nexo"): Queues {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const make = <T>(name: string) =>
    new Queue<T>(name, {
      connection,
      prefix,
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: "exponential", delay: 2_000 },
        removeOnComplete: 1_000,
        removeOnFail: 5_000,
      },
    });
  const queues = {
    evolutionEvents: make<EventJob>(QUEUE_NAMES.evolutionEvents),
    uazapiEvents: make<EventJob>(QUEUE_NAMES.uazapiEvents),
    agentEvents: make<EventJob>(QUEUE_NAMES.agentEvents),
    mediaDownload: make<EventJob>(QUEUE_NAMES.mediaDownload),
    googleSync: make<GoogleSyncJob>(QUEUE_NAMES.googleSync),
    googlePoll: make<GooglePollJob>(QUEUE_NAMES.googlePoll),
    agentNotices: new Queue(QUEUE_NAMES.agentNotices, { connection, prefix }),
  };
  return {
    ...queues,
    async close() {
      await Promise.all(Object.values(queues).map((q) => q.close()));
      connection.disconnect();
    },
  };
}

/**
 * Acorda a entrega dos avisos logo depois do clique. Melhor esforço: com o Redis fora o aviso
 * continua no banco e sai na próxima volta do agendamento do worker (5 s).
 */
export async function wakeAgentNotices(queues: Queues | null): Promise<void> {
  try {
    await queues?.agentNotices.add(
      "deliver",
      {},
      { jobId: "wake", removeOnComplete: true, removeOnFail: true },
    );
  } catch {
    // o agendamento do worker entrega
  }
}
