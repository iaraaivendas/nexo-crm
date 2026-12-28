import { z } from "zod";

/**
 * Aviso do Nexo ao n8n (Nexo → n8n): a equipe assumiu ou devolveu a conversa. O workflow
 * do n8n grava `atendimento_humano` no estado do lead e a Ana se cala. Contrato em
 * docs/integracao-n8n.md, seção "Assumir conversa".
 */
export const AGENT_WEBHOOK_EVENTS = ["conversa.assumida", "conversa.devolvida", "teste"] as const;
export type AgentWebhookEvent = (typeof AGENT_WEBHOOK_EVENTS)[number];

export const agentWebhookPayloadSchema = z.object({
  event_id: z.uuid(),
  evento: z.enum(AGENT_WEBHOOK_EVENTS),
  /** E.164 do contato; nulo no evento `teste`. */
  telefone: z.string().nullable(),
  /** true ao assumir, false ao devolver, nulo no `teste`. */
  atendimento_humano: z.boolean().nullable(),
  por: z.object({ id: z.string(), nome: z.string() }).nullable(),
  /** Quando a equipe clicou (ou quando o Nexo renovou o silêncio). */
  em: z.iso.datetime(),
  /** Renovação automática do silêncio antes das 48 h da Ana, sem novo clique. */
  renovacao: z.boolean(),
});
export type AgentWebhookPayload = z.infer<typeof agentWebhookPayloadSchema>;

export interface AgentNoticeLike {
  eventId: string;
  action: "assumida" | "devolvida";
  phone: string | null;
  requestedBy: string | null;
  requestedByName: string | null;
  requestedAt: Date;
  renewal: boolean;
}

export function noticePayload(notice: AgentNoticeLike): AgentWebhookPayload {
  const assumed = notice.action === "assumida";
  return {
    event_id: notice.eventId,
    evento: assumed ? "conversa.assumida" : "conversa.devolvida",
    telefone: notice.phone,
    atendimento_humano: assumed,
    por: notice.requestedBy ? { id: notice.requestedBy, nome: notice.requestedByName ?? "" } : null,
    em: notice.requestedAt.toISOString(),
    renovacao: notice.renewal,
  };
}

/** "Testar ligação" do Superadmin: o n8n responde sem mexer em nenhum contato. */
export function testPayload(now = new Date()): AgentWebhookPayload {
  return {
    event_id: crypto.randomUUID(),
    evento: "teste",
    telefone: null,
    atendimento_humano: null,
    por: null,
    em: now.toISOString(),
    renovacao: false,
  };
}

export const AGENT_WEBHOOK_TIMEOUT_MS = 5_000;

export type AgentWebhookResult = { ok: true } | { ok: false; error: string };

/**
 * Entrega o aviso. Só 2xx conta como entregue; redirecionamento não é seguido. A mensagem
 * de erro vai para a tela e para o banco: nunca leva o endereço nem o segredo.
 */
export async function postAgentWebhook({
  url,
  secret,
  payload,
  timeoutMs = AGENT_WEBHOOK_TIMEOUT_MS,
  fetch: doFetch = globalThis.fetch,
}: {
  url: string;
  secret: string;
  payload: AgentWebhookPayload;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}): Promise<AgentWebhookResult> {
  try {
    const res = await doFetch(url, {
      method: "POST",
      redirect: "manual",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    await res.body?.cancel().catch(() => {});
    if (res.status >= 200 && res.status < 300) return { ok: true };
    return { ok: false, error: `O n8n respondeu ${res.status}.` };
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      return { ok: false, error: "O n8n não respondeu a tempo." };
    }
    return { ok: false, error: "Não foi possível falar com o n8n." };
  }
}
