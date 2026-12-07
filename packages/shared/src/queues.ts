/** Nomes das filas BullMQ compartilhadas entre API (produz) e worker (consome). */
export const QUEUE_NAMES = {
  evolutionEvents: "evolution-events",
  agentEvents: "agent-events",
  mediaDownload: "media-download",
  googleSync: "google-sync",
  googlePoll: "google-poll",
} as const;

export type QueueKey = keyof typeof QUEUE_NAMES;

export interface EventJob {
  eventId: string;
}

export interface MediaJob {
  organizationId: string;
  messageId: string;
}
