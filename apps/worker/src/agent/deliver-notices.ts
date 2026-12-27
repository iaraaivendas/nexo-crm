import {
  type Cipher,
  claimDueAgentNotices,
  type Db,
  NOTICE_RETRY_BASE_MS,
  recordAgentNoticeResult,
} from "@nexo/db";
import { type AgentWebhookResult, noticePayload, postAgentWebhook } from "@nexo/shared";
import type { Publish } from "../evolution/types.ts";

export interface DeliverNoticesDeps {
  db: Db;
  cipher: Cipher;
  publish?: Publish;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
  retryBaseMs?: number;
  timeoutMs?: number;
}

const UNREADABLE_SECRET = "O segredo do webhook não pôde ser lido. Gere outro.";

/**
 * Entrega ao n8n os avisos de conversa assumida/devolvida que estão na hora: os gravados
 * pelo clique, as novas tentativas e as renovações do silêncio. Roda a cada poucos segundos
 * e quando a API acorda a fila; o aviso mora no banco, então Redis fora só atrasa.
 */
export async function deliverAgentNotices(
  deps: DeliverNoticesDeps,
): Promise<{ delivered: number; failed: number }> {
  const now = deps.now ?? (() => new Date());
  const claimed = await claimDueAgentNotices(deps.db, { now: now() });
  let delivered = 0;
  let failed = 0;
  for (const notice of claimed) {
    let result: AgentWebhookResult;
    let secret: string | null = null;
    try {
      secret = deps.cipher.decrypt(notice.webhookSecretEncrypted);
    } catch {
      secret = null;
    }
    if (secret === null) {
      result = { ok: false, error: UNREADABLE_SECRET };
    } else {
      result = await postAgentWebhook({
        url: notice.webhookUrl,
        secret,
        payload: noticePayload(notice),
        ...(deps.fetch && { fetch: deps.fetch }),
        ...(deps.timeoutMs && { timeoutMs: deps.timeoutMs }),
      });
    }
    const row = await recordAgentNoticeResult(deps.db, {
      id: notice.id,
      eventId: notice.eventId,
      ok: result.ok,
      ...(!result.ok && { error: result.error }),
      now: now(),
      retryBaseMs: deps.retryBaseMs ?? NOTICE_RETRY_BASE_MS,
    });
    if (result.ok) delivered += 1;
    else failed += 1;
    if (row) {
      await deps.publish?.(notice.organizationId, {
        type: "conversation.updated",
        conversationId: notice.conversationId,
      });
    }
  }
  return { delivered, failed };
}
