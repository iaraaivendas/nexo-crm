import { type EventJob, QUEUE_NAMES, type QueueKey } from "@nexo/shared";
import { Queue } from "bullmq";
import { Redis } from "ioredis";

export type Queues = Record<QueueKey, Queue<EventJob>> & { close(): Promise<void> };

export function createQueues(redisUrl: string, prefix = "nexo"): Queues {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const make = (name: string) =>
    new Queue<EventJob>(name, {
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
    evolutionEvents: make(QUEUE_NAMES.evolutionEvents),
    agentEvents: make(QUEUE_NAMES.agentEvents),
    mediaDownload: make(QUEUE_NAMES.mediaDownload),
    googleSync: make(QUEUE_NAMES.googleSync),
    googlePoll: make(QUEUE_NAMES.googlePoll),
  };
  return {
    ...queues,
    async close() {
      await Promise.all(Object.values(queues).map((q) => q.close()));
      connection.disconnect();
    },
  };
}
