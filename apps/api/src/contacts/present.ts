import type { Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import { desc, eq, sql } from "drizzle-orm";
import { appointmentsOfContact } from "../agenda/present.ts";
import { presentHandoff } from "../deals/present.ts";

type ContactRow = typeof schema.contacts.$inferSelect;

const text = (v: unknown) => (typeof v === "string" ? v : null);
const TEMPERATURES = ["frio", "morno", "quente"] as const;

/** Seção "Identificado pela Ana" da ficha. */
function presentAi(state: schema.AgentState) {
  const f = state.fields;
  const temperatura = TEMPERATURES.find((t) => t === f.temperatura) ?? null;
  return {
    procedimento: text(f.procedimento),
    unidade: text(f.unidade),
    temperatura,
    statusFunil: text(f.status_funil),
    handoff: presentHandoff(state.handoff),
    preReserva: text(f.pre_reserva),
    optInFollowup: typeof f.opt_in_followup === "boolean" ? f.opt_in_followup : null,
    updatedAt: state.agentUpdatedAt.toISOString(),
  };
}

/** `ContactDetail` do contrato. */
export async function presentContactDetail(tx: Tx, contact: ContactRow) {
  const cv = schema.conversations;
  const [conv] = await tx
    .select({
      id: cv.id,
      status: cv.status,
      lastMessageAt: cv.lastMessageAt,
      lastMessageText: cv.lastMessagePreview,
      assigneeId: schema.user.id,
      assigneeName: schema.user.name,
    })
    .from(cv)
    .leftJoin(schema.user, eq(schema.user.id, cv.assignedTo))
    .where(eq(cv.contactId, contact.id))
    .orderBy(sql`${cv.lastMessageAt} desc nulls last`, desc(cv.createdAt))
    .limit(1);
  const deals = await schema.latestDealsByContact(tx, [contact.id]);
  const agent = (await schema.agentStateByContact(tx, [contact.id])).get(contact.id);
  const appointments = await appointmentsOfContact(tx, contact.id);

  return {
    id: contact.id,
    name: contact.name,
    phone: contact.phone ?? "",
    email: contact.email,
    origin: contact.origin,
    tags: contact.tags,
    avatarUrl: contact.avatarUrl,
    createdAt: contact.createdAt.toISOString(),
    lastMessageAt: conv?.lastMessageAt?.toISOString() ?? null,
    deal: deals.get(contact.id) ?? null,
    notes: contact.notes,
    optIn: contact.optIn,
    fields: contact.fields,
    ai: agent ? presentAi(agent) : null,
    conversation: conv
      ? {
          id: conv.id,
          status: conv.status,
          assignedTo: conv.assigneeId
            ? { id: conv.assigneeId, name: conv.assigneeName ?? "" }
            : null,
          lastMessageAt: conv.lastMessageAt?.toISOString() ?? null,
          lastMessageText: conv.lastMessageText,
        }
      : null,
    appointments,
  };
}
