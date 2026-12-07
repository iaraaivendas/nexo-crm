export type ConnectionState = "open" | "close" | "connecting";

export type EvolutionEventName =
  | "MESSAGES_UPSERT"
  | "MESSAGES_UPDATE"
  | "SEND_MESSAGE"
  | "CONNECTION_UPDATE"
  | "QRCODE_UPDATED"
  | "CONTACTS_UPDATE";

export const WEBHOOK_EVENTS: EvolutionEventName[] = [
  "MESSAGES_UPSERT",
  "MESSAGES_UPDATE",
  "SEND_MESSAGE",
  "CONNECTION_UPDATE",
  "QRCODE_UPDATED",
  "CONTACTS_UPDATE",
];

export interface MediaToSend {
  mediatype: "image" | "document" | "audio" | "video";
  mimetype: string;
  fileName?: string;
  caption?: string;
  mediaBase64: string;
}

/** Corpo que a Evolution manda ao webhook (formato v2). */
export interface EvolutionWebhookPayload {
  event: string;
  instance: string;
  data: unknown;
  apikey?: string;
  server_url?: string;
  date_time?: string;
  sender?: string;
  destination?: string;
}
