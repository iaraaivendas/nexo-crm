import type { MessageType } from "@nexo/db";
import { normalizePhone } from "@nexo/shared";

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

/** "5551...:12@s.whatsapp.net" → "+5551..." (o JID já é internacional). Igual para todo provedor. */
export function jidToPhone(jid: string | undefined): string | null {
  if (!jid || !/@s\.whatsapp\.net$/i.test(jid)) return null;
  const digits = jid.split("@")[0]?.split(":")[0] ?? "";
  return normalizePhone(`+${digits}`);
}
