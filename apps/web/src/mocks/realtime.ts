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

export function startSimulation(intervalMs = 40_000) {
  if (started || typeof window === "undefined") return;
  started = true;
  window.setInterval(() => {
    if (!sessionUserId()) return;
    const db = getDb();
    const open = db.conversations
      .filter((c) => c.status === "aberta" && c.orgId === "org_aurora")
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
      .slice(0, 12);
    const conv = open[turn % Math.max(open.length, 1)];
    turn += 1;
    if (!conv) return;
    const m: DbMessage = {
      id: newId("msg"),
      orgId: conv.orgId,
      conversationId: conv.id,
      direction: "in",
      author: { type: "contact" },
      type: "text",
      text: INCOMING[turn % INCOMING.length] ?? "Oi!",
      media: null,
      status: null,
      error: null,
      sentAt: new Date().toISOString(),
    };
    db.messages.push(m);
    conv.lastMessageAt = m.sentAt;
    conv.unread += 1;
    publish({ type: "message.created", conversationId: conv.id, messageId: m.id });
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
        publish({ type: "message.created", conversationId: conv.id, messageId: reply.id });
        publish({ type: "conversation.updated", conversationId: conv.id });
      }, 4000);
    }
  }, intervalMs);
}
