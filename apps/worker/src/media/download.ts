import * as schema from "@nexo/db";
import { type Db, withOrg } from "@nexo/db";
import type { MediaJob } from "@nexo/shared";
import { mediaKey, type Storage } from "@nexo/storage";
import { eq } from "drizzle-orm";
import type { Publish } from "../evolution/types.ts";

export interface MediaDeps {
  db: Db;
  evolution: {
    getBase64FromMediaMessage(
      instance: string,
      message: { key: { id: string } },
    ): Promise<{ base64: string; mimetype: string }>;
  };
  storage: Storage;
  publish: Publish;
}

/**
 * Baixa a mídia da mensagem pela Evolution e grava no bucket privado
 * (`org/<orgId>/media/<messageId>`). Lança em falha: o BullMQ tenta de novo.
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
      })
      .from(m)
      .leftJoin(schema.whatsappConnections, eq(schema.whatsappConnections.id, m.connectionId))
      .where(eq(m.id, job.messageId)),
  );
  if (!row || row.mediaStatus === "pronta") return;
  if (!row.waMessageId || !row.instanceName) {
    throw new Error("mensagem sem id do WhatsApp ou sem conexão: não dá para baixar a mídia");
  }

  const media = await deps.evolution.getBase64FromMediaMessage(row.instanceName, {
    key: { id: row.waMessageId },
  });
  const body = Buffer.from(media.base64, "base64");
  if (body.length === 0) throw new Error("Evolution devolveu mídia vazia");
  const contentType = media.mimetype || row.mediaMime || "application/octet-stream";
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
