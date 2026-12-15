import type { MessageType } from "@nexo/db";

/** Mensagem no formato do Nexo, igual para todo provedor de WhatsApp (Evolution, Uazapi). */
export interface NormalizedMessage {
  waMessageId: string;
  remoteJid: string;
  /** E.164; nulo quando o contato só aparece como @lid. */
  phone: string | null;
  fromMe: boolean;
  pushName: string | null;
  type: MessageType;
  text: string | null;
  media?: { mimetype: string; fileName?: string; needsDownload: true };
  meta?: Record<string, unknown>;
  sentAt: Date;
  /** phone = celular da empresa; api = envio pela API (Ana/n8n ou o próprio CRM). */
  source: "phone" | "api" | "unknown";
}
