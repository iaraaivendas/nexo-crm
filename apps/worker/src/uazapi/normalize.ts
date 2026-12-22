import type { MessageType } from "@nexo/db";
import { jidToPhone, type NormalizedMessage } from "../messages/normalized.ts";

export type UazapiPayload = Record<string, unknown> & { EventType?: string };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : undefined;
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

const IGNORED_CHAT = /@(newsletter|broadcast)$/i;

/**
 * Avisos que não são mensagem para a caixa: reações, fixação, voto de enquete, protocolo
 * (apagar/editar), chave de grupo, contexto, "manter no chat" e edição. Mesma lista da Evolution.
 */
const NOT_A_MESSAGE = new Set([
  "ReactionMessage",
  "EncReactionMessage",
  "PinInChatMessage",
  "PollUpdateMessage",
  "ProtocolMessage",
  "SenderKeyDistributionMessage",
  "MessageContextInfo",
  "KeepInChatMessage",
  "EditedMessage",
]);

interface Spec {
  type: MessageType;
  /** MIME de reserva; o do aviso (`content.mimetype`) vence quando vem. O definitivo sai do download. */
  mime?: string;
}

const SPECS: Record<string, Spec> = {
  Conversation: { type: "text" },
  ExtendedTextMessage: { type: "text" },
  ImageMessage: { type: "image", mime: "image/jpeg" },
  AudioMessage: { type: "audio", mime: "audio/mpeg" },
  VideoMessage: { type: "video", mime: "video/mp4" },
  PtvMessage: { type: "video", mime: "video/mp4" },
  DocumentMessage: { type: "document", mime: "application/octet-stream" },
  StickerMessage: { type: "sticker", mime: "image/webp" },
  LottieStickerMessage: { type: "sticker", mime: "image/webp" },
  LocationMessage: { type: "location" },
  LiveLocationMessage: { type: "location" },
  ContactMessage: { type: "contact" },
  ContactsArrayMessage: { type: "contact" },
};

/** Texto da mensagem; a legenda de mídia vem em `text`, com `content.caption` de reserva. */
function messageText(message: Obj, content: unknown, spec: Spec | undefined): string | null {
  if (spec?.type === "location" || spec?.type === "contact") return null;
  if (spec?.type === "audio" || spec?.type === "sticker") return null;
  const fromContent = typeof content === "string" ? content : str(obj(content)?.caption);
  return str(message.text) ?? str(fromContent) ?? null;
}

/** A Uazapi manda milissegundos; abaixo de 1e12 (antes de 2001 em ms) o valor só pode ser segundos. */
function toDate(ts: unknown): Date {
  const n = typeof ts === "number" ? ts : typeof ts === "string" ? Number(ts) : Number.NaN;
  if (!Number.isFinite(n) || n <= 0) return new Date();
  return new Date(n < 1e12 ? n * 1000 : n);
}

/**
 * Converte um aviso `messages` da Uazapi no formato do Nexo.
 * `null` para qualquer outro tipo de aviso, grupo, canal, lista de transmissão, reação,
 * fixação, voto de enquete e edição.
 */
export function normalizeUazapiMessage(p: UazapiPayload): NormalizedMessage | null {
  if (p.EventType !== "messages") return null;
  const message = obj(p.message);
  if (!message) return null;
  const waMessageId = str(message.messageid);
  const chatid = str(message.chatid);
  if (!waMessageId || !chatid) return null;
  if (message.isGroup || IGNORED_CHAT.test(chatid) || /@g\.us$/i.test(chatid)) return null;
  const messageType = str(message.messageType) ?? "";
  if (NOT_A_MESSAGE.has(messageType)) return null;
  // Edição chega como mensagem nova com o id da original em `edited`.
  if (message.edited) return null;

  const fromMe = message.fromMe === true;
  const content = message.content;
  const info = obj(content);
  const spec = SPECS[messageType];
  const type: MessageType = spec?.type ?? "other";

  let media: NormalizedMessage["media"];
  if (spec?.mime) {
    const fileName = type === "document" ? (str(info?.fileName) ?? str(info?.title)) : undefined;
    media = {
      mimetype: str(info?.mimetype) ?? spec.mime,
      ...(fileName ? { fileName } : {}),
      needsDownload: true,
    };
  }

  // Duração de áudio e vídeo, como o normalizador da Evolution (a caixa lê `meta.durationSec`).
  const seconds = typeof info?.seconds === "number" && info.seconds > 0 ? info.seconds : undefined;
  const meta: Obj | undefined =
    type === "location" || type === "contact"
      ? { content }
      : (type === "audio" || type === "video") && seconds
        ? { durationSec: seconds }
        : undefined;

  return {
    waMessageId,
    remoteJid: chatid,
    phone: jidToPhone(chatid),
    fromMe,
    pushName: fromMe ? null : (str(message.senderName) ?? null),
    type,
    text: messageText(message, content, spec),
    ...(media ? { media } : {}),
    ...(meta ? { meta } : {}),
    sentAt: toDate(message.messageTimestamp),
    source: fromMe ? (message.wasSentByApi === true ? "api" : "phone") : "unknown",
  };
}

/** Cópia sem o `token` da instância, que a Uazapi manda na raiz de todo aviso. */
export function stripInstanceToken<T>(payload: T): T {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return payload;
  const { token: _token, ...rest } = payload as Record<string, unknown>;
  return rest as T;
}
