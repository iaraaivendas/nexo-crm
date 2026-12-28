import type { WhatsappProvider } from "@nexo/db";
import type { MediaToSend } from "@nexo/evolution";
import { UazapiError, type UazapiMedia } from "@nexo/uazapi";
import type { FastifyInstance } from "fastify";

/** Teto do arquivo enviado pela Uazapi (o corpo vai em base64 dentro do JSON). */
export const MAX_SEND_BYTES = 24 * 1024 * 1024;

export interface SenderConnection {
  provider: WhatsappProvider;
  instanceName: string;
  credentialsEncrypted: string | null;
}

/** Envio de uma mensagem já gravada, igual para qualquer provedor. `waMessageId` é o id do provedor. */
export interface WhatsappSender {
  sendText(to: string, text: string): Promise<{ waMessageId: string }>;
  sendMedia(to: string, media: MediaToSend): Promise<{ waMessageId: string }>;
}

const NOT_CONFIGURED = "Orkesio não configurada para esta conexão";

/**
 * Destino no formato da Uazapi: telefone vira só dígitos ("+55 (11) 9..." → "5511..."); qualquer
 * JID (tem `@`) segue como está, pois a Uazapi aceita `<id>@lid` e `<id>@s.whatsapp.net`.
 */
export function uazapiRecipient(to: string): string {
  return to.includes("@") ? to : to.replace(/\D/g, "");
}

const BLOCKED = "Envio bloqueado: número fora da lista de teste";

/**
 * Trava de teste. Lista vazia não restringe (produção); lista preenchida só deixa passar quem tem
 * os mesmos dígitos de um número dela. JID que não é `@s.whatsapp.net` (`@lid`, grupo) conta como
 * fora, pois não dá para saber de quem é o número.
 */
export function assertTestRecipient(allowlist: string[], to: string): void {
  if (allowlist.length === 0) return;
  const at = to.indexOf("@");
  if (at !== -1 && to.slice(at) !== "@s.whatsapp.net") throw new Error(BLOCKED);
  const digits = (at === -1 ? to : to.slice(0, at)).replace(/\D/g, "");
  if (!digits || !allowlist.includes(digits)) throw new Error(BLOCKED);
}

/**
 * Linha de log da subida do servidor: a trava de teste está ligada ou não. Só a quantidade,
 * nunca os números.
 */
export function testLockLogLine(allowlist: string[]): string {
  return allowlist.length > 0
    ? `trava de teste: ligada (${allowlist.length} números)`
    : "trava de teste: desligada";
}

function toUazapiMedia(media: MediaToSend): UazapiMedia {
  const bytes = Buffer.byteLength(media.mediaBase64, "base64");
  if (bytes > MAX_SEND_BYTES) throw new Error("Arquivo acima de 24 MB para o WhatsApp");
  // Áudio em ogg é nota de voz (ptt); os outros áudios vão como arquivo de áudio.
  const isOgg = media.mimetype.split(";")[0]?.trim().toLowerCase() === "audio/ogg";
  return {
    type: media.mediatype === "audio" ? (isOgg ? "ptt" : "audio") : media.mediatype,
    base64: media.mediaBase64,
    mimetype: media.mimetype,
    fileName: media.fileName,
    caption: media.caption,
  };
}

function uazapiSender(app: FastifyInstance, conn: SenderConnection): WhatsappSender {
  const client = app.uazapi;
  if (!client || !conn.credentialsEncrypted) throw new Error(NOT_CONFIGURED);
  let token: string;
  try {
    token = app.cipher.decrypt(conn.credentialsEncrypted);
  } catch {
    // Chave trocada ou dado corrompido. Sem repassar o erro da cifra.
    throw new Error(NOT_CONFIGURED);
  }

  /**
   * Só `UazapiError` sai daqui. O cliente repassa erro de rede cru (ex.: `TypeError: fetch failed`);
   * ele vira `UazapiError` sem resposta (status 0), para o texto da tela ser sempre o nosso.
   */
  async function call(send: () => Promise<{ waMessageId: string }>) {
    try {
      return await send();
    } catch (error) {
      if (error instanceof UazapiError) throw error;
      app.log.warn(
        { error: error instanceof Error ? error.message : String(error) },
        "falha de rede ao enviar pela Uazapi",
      );
      throw new UazapiError(0, null, null, "Uazapi inacessível");
    }
  }

  return {
    sendText: (to, text) => call(() => client.sendText(token, uazapiRecipient(to), text)),
    sendMedia: async (to, media) => {
      // Fora do `call`: o limite de tamanho é nosso, falha antes de qualquer chamada à Uazapi.
      const uazapiMedia = toUazapiMedia(media);
      return call(() => client.sendMedia(token, uazapiRecipient(to), uazapiMedia));
    },
  };
}

function evolutionSender(app: FastifyInstance, conn: SenderConnection): WhatsappSender {
  const client = app.evolution;
  if (!client) throw new Error("WhatsApp não configurado no servidor");
  return {
    sendText: (to, text) => client.sendText(conn.instanceName, to, text),
    sendMedia: (to, media) => client.sendMedia(conn.instanceName, to, media),
  };
}

/** Escolhe o envio pelo provedor da conexão. Lança com texto próprio se o provedor não puder enviar. */
export function senderFor(app: FastifyInstance, conn: SenderConnection): WhatsappSender {
  switch (conn.provider) {
    case "evolution":
      return evolutionSender(app, conn);
    case "uazapi":
      return uazapiSender(app, conn);
    case "meta":
      throw new Error("API oficial da Meta ainda não disponível");
    default:
      throw new Error("Provedor de WhatsApp desconhecido");
  }
}
