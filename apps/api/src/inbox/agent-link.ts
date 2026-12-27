import type { Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";

const a = schema.agents;
/** Agente ligado ao n8n: ativo, com endereço do webhook e segredo. */
const linked = and(
  eq(a.active, true),
  isNotNull(a.webhookUrl),
  isNotNull(a.webhookSecretEncrypted),
);

/**
 * Quem recebe o aviso de Assumir/Devolver deste contato: o agente do funil do card mais
 * recente, se estiver ligado; senão o agente ligado mais antigo da organização.
 */
export async function linkedAgentFor(tx: Tx, contactId: string): Promise<string | null> {
  const d = schema.deals;
  const [byDeal] = await tx
    .select({ id: a.id })
    .from(d)
    .innerJoin(a, eq(a.pipelineId, d.pipelineId))
    .where(and(eq(d.contactId, contactId), linked))
    .orderBy(desc(d.createdAt))
    .limit(1);
  if (byDeal) return byDeal.id;
  const [first] = await tx
    .select({ id: a.id })
    .from(a)
    .where(linked)
    .orderBy(asc(a.createdAt))
    .limit(1);
  return first?.id ?? null;
}

/** A organização tem agente ligado ao n8n? Decide se o botão Assumir aparece. */
export async function hasLinkedAgent(tx: Tx): Promise<boolean> {
  const [row] = await tx.select({ yes: sql<boolean>`true` }).from(a).where(linked).limit(1);
  return Boolean(row);
}

/** O que a tela mostra do aviso: nunca o endereço, o segredo nem o telefone. */
export function presentNotice(notice: schema.AgentNotice | undefined) {
  if (!notice) return null;
  return {
    action: notice.action,
    status: notice.status,
    attempts: notice.attempts,
    error: notice.lastError,
  };
}
