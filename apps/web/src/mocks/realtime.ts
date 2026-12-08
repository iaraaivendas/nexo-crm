/** Simula o tempo real no modo mock: chega uma mensagem nova a cada ~40 s e a Ana responde quando conduz. */
import type { DbMessage } from "./db-types.ts";
import { AGENT_ID } from "./seed.ts";
import { getDb, newId, publish, sessionUserId } from "./state.ts";

const INCOMING = [
  "Oi, ainda tem horário essa semana?",
  "Qual o valor do pacote de drenagem?",
  "Pode ser às 16h?",
  "Obrigada! Até amanhã.",
  "Vocês atendem no sábado?",
  "Consigo pagar no pix?",
  "Preciso levar algum exame?",
  "Tem estacionamento perto da clínica?",
];
const ANA_REPLY = [
  "Oi! Tenho sim. Prefere manhã ou tarde?",
  "Claro! Vou te passar os detalhes agora mesmo.",
  "Atendemos no sábado de manhã nas duas unidades.",
];

let started = false;
let turn = 0;

/**
 * Chega uma mensagem do contato numa conversa aberta (a mais recente da vez, ou a de `conversationId`);
 * se a Ana conduz, ela responde 4 s depois. Devolve o id da conversa.
 */
export function receiveMessage(conversationId?: string, text?: string): string | null {
  const db = getDb();
  const open = db.conversations
    .filter((c) => c.status === "aberta" && c.orgId === "org_aurora")
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
    .slice(0, 12);
  const conv = conversationId
    ? db.conversations.find((c) => c.id === conversationId)
    : open[turn % Math.max(open.length, 1)];
  turn += 1;
  if (!conv) return null;
  const m: DbMessage = {
    id: newId("msg"),
    orgId: conv.orgId,
    conversationId: conv.id,
    direction: "in",
    author: { type: "contact" },
    type: "text",
    text: text ?? INCOMING[turn % INCOMING.length] ?? "Oi!",
    media: null,
    status: null,
    error: null,
    sentAt: new Date().toISOString(),
  };
  db.messages.push(m);
  conv.lastMessageAt = m.sentAt;
  conv.unread += 1;
  if (conv.status === "resolvida") conv.status = "aberta";
  publish({ type: "message.created", conversationId: conv.id, messageId: m.id, direction: "in" });
  publish({ type: "conversation.updated", conversationId: conv.id });

  if (conv.aiHandling) {
    window.setTimeout(() => {
      const reply: DbMessage = {
        ...m,
        id: newId("msg"),
        direction: "out",
        author: { type: "agent", id: AGENT_ID, name: "Ana" },
        text: ANA_REPLY[turn % ANA_REPLY.length] ?? "Oi!",
        status: "entregue",
        sentAt: new Date().toISOString(),
      };
      db.messages.push(reply);
      conv.lastMessageAt = reply.sentAt;
      publish({
        type: "message.created",
        conversationId: conv.id,
        messageId: reply.id,
        direction: "out",
      });
      publish({ type: "conversation.updated", conversationId: conv.id });
    }, 4000);
  }
  return conv.id;
}

declare global {
  interface Window {
    /** Só no modo mock: ganchos para os testes de ponta a ponta. */
    __nexoMock?: { receive: typeof receiveMessage };
  }
}

export function startSimulation(intervalMs = 40_000) {
  if (started || typeof window === "undefined") return;
  started = true;
  window.__nexoMock = { receive: receiveMessage };
  window.setInterval(() => {
    if (!sessionUserId()) return;
    receiveMessage();
  }, intervalMs);
}
