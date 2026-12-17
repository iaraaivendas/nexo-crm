import * as schema from "@nexo/db";
import { type Cipher, type Db, withOrg } from "@nexo/db";
import type { MediaJob } from "@nexo/shared";
import { mediaKey, type Storage } from "@nexo/storage";
import type { UazapiClient } from "@nexo/uazapi";
import { eq } from "drizzle-orm";
import type { Publish } from "../evolution/types.ts";

export interface MediaDeps {
  db: Db;
  storage: Storage;
  publish: Publish;
  /** Decifra o token da instância Uazapi (`whatsapp_connections.credentials_encrypted`). */
  cipher: Cipher;
  /** `null` quando EVOLUTION_BASE_URL/EVOLUTION_GLOBAL_APIKEY não estão definidas. */
  evolution: {
    getBase64FromMediaMessage(
      instance: string,
      message: { key: { id: string } },
    ): Promise<{ base64: string; mimetype: string }>;
  } | null;
  /** `null` quando UAZAPI_BASE_URL não está definida. */
  uazapi: Pick<UazapiClient, "downloadMedia"> | null;
  /** Só os testes trocam: baixa o arquivo que a Uazapi indicou. */
  fetchUrl?: typeof fetchMediaUrl;
}

/**
 * A mídia não deve ser baixada nunca (link que não é https, arquivo grande demais): não adianta
 * tentar de novo. `downloadMedia` marca a mensagem como falha e termina sem lançar.
 */
export class MediaRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaRejectedError";
  }
}

const MAX_MEDIA_BYTES = 100 * 1024 * 1024;
const MEDIA_TIMEOUT_MS = 60_000;
const MAX_REDIRECTS = 3;

function requireHttps(link: string): void {
  let protocol = "";
  try {
    protocol = new URL(link).protocol;
  } catch {
    // link malformado: recusado como qualquer outro que não seja https
  }
  if (protocol !== "https:") throw new MediaRejectedError("link de mídia recusado");
}

/**
 * Baixa o arquivo que a Uazapi indicou. Só https (também nos redirecionamentos), com limite de
 * bytes conferido no `content-length` e durante a leitura do corpo, e com prazo para tudo isso.
 * O token da instância não vai nesta chamada, e os erros não repetem o link (pode ser assinado).
 */
export async function fetchMediaUrl(
  url: string,
  opts: { maxBytes?: number; timeoutMs?: number; fetch?: typeof fetch } = {},
): Promise<{ body: Buffer; contentType: string | null }> {
  const maxBytes = opts.maxBytes ?? MAX_MEDIA_BYTES;
  const doFetch = opts.fetch ?? fetch;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? MEDIA_TIMEOUT_MS);
  const tooBig = () => new MediaRejectedError("mídia acima de 100 MB");

  try {
    let link = url;
    for (let redirects = 0; ; redirects++) {
      requireHttps(link);
      const res = await doFetch(link, { signal, redirect: "manual" });

      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel();
        const location = res.headers.get("location");
        if (!location) throw new Error(`download da mídia respondeu ${res.status} sem destino`);
        if (redirects >= MAX_REDIRECTS)
          throw new Error("download da mídia com redirecionamentos demais");
        link = new URL(location, link).toString();
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new Error(`download da mídia respondeu ${res.status}`);
      }

      const declared = Number(res.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > maxBytes) {
        await res.body?.cancel();
        throw tooBig();
      }

      const chunks: Uint8Array[] = [];
      let total = 0;
      const reader = res.body?.getReader();
      try {
        while (reader) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBytes) throw tooBig();
          chunks.push(value);
        }
      } finally {
        await reader?.cancel().catch(() => {});
      }
      return { body: Buffer.concat(chunks, total), contentType: res.headers.get("content-type") };
    }
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new Error("download da mídia não respondeu a tempo");
    }
    throw error;
  }
}

interface MediaRow {
  waMessageId: string;
  instanceName: string;
  credentialsEncrypted: string | null;
}

interface Downloaded {
  body: Buffer;
  contentType: string | null;
}

async function fromEvolution(deps: MediaDeps, row: MediaRow): Promise<Downloaded> {
  if (!deps.evolution) {
    throw new Error("EVOLUTION_BASE_URL/EVOLUTION_GLOBAL_APIKEY não definidas");
  }
  const media = await deps.evolution.getBase64FromMediaMessage(row.instanceName, {
    key: { id: row.waMessageId },
  });
  const body = Buffer.from(media.base64, "base64");
  if (body.length === 0) throw new Error("Evolution devolveu mídia vazia");
  return { body, contentType: media.mimetype };
}

async function fromUazapi(deps: MediaDeps, row: MediaRow): Promise<Downloaded> {
  if (!deps.uazapi) throw new Error("UAZAPI_BASE_URL não definida");
  if (!row.credentialsEncrypted) throw new Error("conexão Uazapi sem credencial");
  let token: string;
  try {
    token = deps.cipher.decrypt(row.credentialsEncrypted);
  } catch {
    // Chave trocada ou dado corrompido. Sem repassar o erro da cifra.
    throw new Error("credencial da conexão Uazapi ilegível");
  }
  const file = await deps.uazapi.downloadMedia(token, row.waMessageId);
  const fetched = await (deps.fetchUrl ?? fetchMediaUrl)(file.fileURL);
  if (fetched.body.length === 0) throw new Error("Uazapi devolveu mídia vazia");
  return { body: fetched.body, contentType: file.mimetype || fetched.contentType };
}

/**
 * Baixa a mídia da mensagem pelo provedor da conexão (Evolution ou Uazapi) e grava no bucket
 * privado (`org/<orgId>/media/<messageId>`). Lança em falha: o BullMQ tenta de novo. Só a
 * mídia recusada (`MediaRejectedError`) é marcada como falha na hora, sem nova tentativa.
 */
export async function downloadMedia(deps: MediaDeps, job: MediaJob): Promise<void> {
  const m = schema.messages;
  const [row] = await withOrg(deps.db, job.organizationId, (tx) =>
    tx
      .select({
        id: m.id,
        conversationId: m.conversationId,
        waMessageId: m.waMessageId,
        mediaStatus: m.mediaStatus,
        mediaMime: m.mediaMime,
        status: m.status,
        instanceName: schema.whatsappConnections.instanceName,
        provider: schema.whatsappConnections.provider,
        credentialsEncrypted: schema.whatsappConnections.credentialsEncrypted,
      })
      .from(m)
      .leftJoin(schema.whatsappConnections, eq(schema.whatsappConnections.id, m.connectionId))
      .where(eq(m.id, job.messageId)),
  );
  if (!row || row.mediaStatus === "pronta") return;
  if (!row.waMessageId || !row.instanceName) {
    throw new Error("mensagem sem id do WhatsApp ou sem conexão: não dá para baixar a mídia");
  }
  const source: MediaRow = {
    waMessageId: row.waMessageId,
    instanceName: row.instanceName,
    credentialsEncrypted: row.credentialsEncrypted,
  };

  let media: Downloaded;
  try {
    media =
      row.provider === "uazapi"
        ? await fromUazapi(deps, source)
        : await fromEvolution(deps, source);
  } catch (error) {
    if (error instanceof MediaRejectedError) {
      await markMediaFailed(deps, job);
      return;
    }
    throw error;
  }
  const { body } = media;
  const contentType = media.contentType || row.mediaMime || "application/octet-stream";
  const key = mediaKey(job.organizationId, row.id);
  await deps.storage.putObject(key, body, contentType);

  await withOrg(deps.db, job.organizationId, (tx) =>
    tx
      .update(m)
      .set({ mediaKey: key, mediaSize: body.length, mediaMime: contentType, mediaStatus: "pronta" })
      .where(eq(m.id, row.id)),
  );
  await deps.publish(job.organizationId, {
    type: "message.updated",
    conversationId: row.conversationId,
    messageId: row.id,
    status: row.status ?? "recebida",
  });
}

/** Esgotadas as tentativas: a tela mostra "mídia indisponível". */
export async function markMediaFailed(
  deps: Pick<MediaDeps, "db" | "publish">,
  job: MediaJob,
): Promise<void> {
  const m = schema.messages;
  const [row] = await withOrg(deps.db, job.organizationId, (tx) =>
    tx
      .update(m)
      .set({ mediaStatus: "falhou" })
      .where(eq(m.id, job.messageId))
      .returning({ id: m.id, conversationId: m.conversationId, status: m.status }),
  );
  if (!row) return;
  await deps.publish(job.organizationId, {
    type: "message.updated",
    conversationId: row.conversationId,
    messageId: row.id,
    status: row.status ?? "recebida",
  });
}
