/** Nomes das filas BullMQ compartilhadas entre API (produz) e worker (consome). */
export const QUEUE_NAMES = {
  evolutionEvents: "evolution-events",
  uazapiEvents: "uazapi-events",
  agentEvents: "agent-events",
  mediaDownload: "media-download",
  googleSync: "google-sync",
  googlePoll: "google-poll",
  /** Avisos ao n8n de conversa assumida/devolvida (o job só acorda a entrega). */
  agentNotices: "agent-notices",
} as const;

export type QueueKey = keyof typeof QUEUE_NAMES;

export interface EventJob {
  eventId: string;
}

/** Levar um agendamento para o Google do profissional. */
export interface GoogleSyncJob {
  organizationId: string;
  appointmentId: string;
}

/** Ler os eventos do Google: de um vínculo ou, sem `linkId`, de todos. */
export interface GooglePollJob {
  linkId?: string;
}

export interface MediaJob {
  organizationId: string;
  messageId: string;
}
