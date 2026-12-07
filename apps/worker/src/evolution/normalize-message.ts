import type { MessageType } from "@nexo/db";
import { normalizePhone } from "@nexo/shared";
import type { EvolutionPayload } from "./types.ts";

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

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : undefined;
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

const IGNORED_CHAT = /(@g\.us|@broadcast|@newsletter)$/i;

/** Tipos que não são mensagem para a caixa: reações, protocolo, chaves de grupo etc. */
const NOT_A_MESSAGE = new Set([
  "reactionMessage",
  "protocolMessage",
  "senderKeyDistributionMessage",
  "messageContextInfo",
  "pollUpdateMessage",
  "keepInChatMessage",
  "encReactionMessage",
  "editedMessage",
]);

const WRAPPERS = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
];

const MEDIA: Record<string, { type: MessageType; mime: string }> = {
  imageMessage: { type: "image", mime: "image/jpeg" },
  audioMessage: { type: "audio", mime: "audio/ogg" },
  videoMessage: { type: "video", mime: "video/mp4" },
  documentMessage: { type: "document", mime: "application/octet-stream" },
  stickerMessage: { type: "sticker", mime: "image/webp" },
};

function unwrap(message: Obj): Obj {
  let current = message;
  for (let depth = 0; depth < 4; depth++) {
    const wrapper = WRAPPERS.map((w) => obj(obj(current[w])?.message)).find(Boolean);
    if (!wrapper) break;
    current = wrapper;
  }
  return current;
}

/** "5551...:12@s.whatsapp.net" → "+5551..." (o JID já é internacional). */
function jidToPhone(jid: string | undefined): string | null {
  if (!jid || !/@s\.whatsapp\.net$/i.test(jid)) return null;
  const digits = jid.split("@")[0]?.split(":")[0] ?? "";
  return normalizePhone(`+${digits}`);
}

function toDate(ts: unknown, fallback: unknown): Date {
  let seconds: number | undefined;
  if (typeof ts === "number") seconds = ts;
  else if (typeof ts === "string" && /^\d+$/.test(ts)) seconds = Number(ts);
  else if (obj(ts) && typeof obj(ts)?.low === "number") seconds = (obj(ts)?.low as number) >>> 0;
  if (seconds && seconds > 0) return new Date(seconds * 1000);
  const parsed = typeof fallback === "string" ? new Date(fallback) : undefined;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date();
}

function vcardPhone(vcard: string | undefined): string | null {
  const waid = vcard?.match(/waid=(\d+)/)?.[1];
  if (waid) return normalizePhone(`+${waid}`);
  const tel = vcard?.match(/TEL[^:]*:([+\d\s()-]+)/)?.[1];
  return tel ? normalizePhone(tel.trim()) : null;
}

function content(message: Obj): Pick<NormalizedMessage, "type" | "text" | "media" | "meta"> | null {
  const keys = Object.keys(message);
  if (typeof message.conversation === "string") return { type: "text", text: message.conversation };
  const ext = obj(message.extendedTextMessage);
  if (ext) return { type: "text", text: str(ext.text) ?? null };

  for (const [key, spec] of Object.entries(MEDIA)) {
    const m = obj(message[key]);
    if (!m) continue;
    const fileName = str(m.fileName);
    const caption = str(m.caption);
    return {
      type: spec.type,
      text: caption ?? (spec.type === "document" ? (fileName ?? null) : null),
      media: {
        mimetype: str(m.mimetype) ?? spec.mime,
        ...(fileName ? { fileName } : {}),
        needsDownload: true,
      },
    };
  }

  const loc = obj(message.locationMessage) ?? obj(message.liveLocationMessage);
  if (loc) {
    const label = [str(loc.name), str(loc.address)].filter(Boolean).join(" — ");
    return {
      type: "location",
      text: label || "Localização",
      meta: { latitude: loc.degreesLatitude, longitude: loc.degreesLongitude },
    };
  }

  const contact = obj(message.contactMessage);
  if (contact) {
    const name = str(contact.displayName) ?? "Contato";
    const phone = vcardPhone(str(contact.vcard));
    return { type: "contact", text: `Contato: ${name}${phone ? ` (${phone})` : ""}` };
  }
  const contacts = obj(message.contactsArrayMessage);
  if (contacts) {
    const list = Array.isArray(contacts.contacts) ? contacts.contacts : [];
    const names = list.map((c) => str(obj(c)?.displayName)).filter(Boolean);
    return {
      type: "contact",
      text: `Contatos: ${names.join(", ") || str(contacts.displayName) || list.length}`,
    };
  }

  const meaningful = keys.filter((k) => !NOT_A_MESSAGE.has(k));
  if (meaningful.length === 0) return null;
  return { type: "other", text: null };
}

/**
 * Converte um `messages.upsert`/`send.message` da Evolution no formato do Nexo.
 * `null` para grupo, status, newsletter, reações e mensagens de protocolo.
 */
export function normalizeMessage(payload: EvolutionPayload): NormalizedMessage | null {
  const data = obj(payload.data);
  const key = obj(data?.key);
  const remoteJid = str(key?.remoteJid);
  const waMessageId = str(key?.id);
  if (!data || !key || !remoteJid || !waMessageId) return null;
  if (IGNORED_CHAT.test(remoteJid)) return null;

  const message = obj(data.message);
  if (!message) return null;
  const body = content(unwrap(message));
  if (!body) return null;

  const fromMe = key.fromMe === true;
  const isApi =
    String(payload.event ?? "")
      .toLowerCase()
      .replace(/_/g, ".") === "send.message";
  const phone =
    jidToPhone(remoteJid) ??
    jidToPhone(str(key.remoteJidAlt)) ??
    jidToPhone(str(key.senderPn)) ??
    jidToPhone(str(data.senderPn));

  return {
    waMessageId,
    remoteJid,
    phone,
    fromMe,
    pushName: str(data.pushName) ?? null,
    ...body,
    sentAt: toDate(data.messageTimestamp, payload.date_time),
    source: isApi ? "api" : fromMe ? "phone" : "unknown",
  };
}

/** Rótulo curto para a lista de conversas. */
export function messagePreview(msg: Pick<NormalizedMessage, "type" | "text">): string {
  const labels: Record<MessageType, string> = {
    text: "Mensagem",
    image: "Foto",
    audio: "Áudio",
    video: "Vídeo",
    document: "Documento",
    sticker: "Figurinha",
    location: "Localização",
    contact: "Contato",
    other: "Mensagem",
  };
  const text = msg.text?.trim();
  if (msg.type === "text" || msg.type === "location" || msg.type === "contact") {
    return (text || labels[msg.type]).slice(0, 140);
  }
  return (text ? `${labels[msg.type]}: ${text}` : labels[msg.type]).slice(0, 140);
}
