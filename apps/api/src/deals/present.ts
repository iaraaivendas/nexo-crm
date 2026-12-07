import type { Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import { eq, inArray } from "drizzle-orm";
import { nextAppointmentsByContact } from "../agenda/present.ts";

type DealRow = typeof schema.deals.$inferSelect;

/** `Handoff` do contrato a partir do que o agente gravou no card. */
export function presentHandoff(h: schema.DealHandoff | null | undefined) {
  if (!h?.ativo) return null;
  // O agente manda o horário com o fuso dele (ex.: -03:00); a API fala sempre em UTC.
  const since = h.desde ? new Date(h.desde) : null;
  return {
    active: true,
    to: h.destino,
    reason: h.motivo,
    since: since && !Number.isNaN(since.getTime()) ? since.toISOString() : null,
  };
}

/** `Deal` do contrato. */
export async function presentDeals(tx: Tx, rows: DealRow[]) {
  if (rows.length === 0) return [];
  const contactIds = [...new Set(rows.map((d) => d.contactId))];
  const conversationIds = [
    ...new Set(rows.map((d) => d.conversationId).filter((id): id is string => id !== null)),
  ];
  const userIds = [
    ...new Set(rows.map((d) => d.assignedTo).filter((id): id is string => id !== null)),
  ];
  const [contacts, conversations, users, nextAppointments] = await Promise.all([
    tx
      .select({
        id: schema.contacts.id,
        name: schema.contacts.name,
        phone: schema.contacts.phone,
        origin: schema.contacts.origin,
      })
      .from(schema.contacts)
      .where(inArray(schema.contacts.id, contactIds)),
    conversationIds.length === 0
      ? []
      : tx
          .select({
            id: schema.conversations.id,
            aiHandling: schema.conversations.aiHandling,
            lastMessageAt: schema.conversations.lastMessageAt,
            unread: schema.conversations.unread,
          })
          .from(schema.conversations)
          .where(inArray(schema.conversations.id, conversationIds)),
    userIds.length === 0
      ? []
      : tx
          .select({ id: schema.user.id, name: schema.user.name })
          .from(schema.user)
          .where(inArray(schema.user.id, userIds)),
    nextAppointmentsByContact(tx, contactIds),
  ]);
  const contactBy = new Map(contacts.map((c) => [c.id, c]));
  const conversationBy = new Map(conversations.map((c) => [c.id, c]));
  const nameBy = new Map(users.map((u) => [u.id, u.name]));

  return rows.map((d) => {
    const contact = contactBy.get(d.contactId);
    const conv = d.conversationId ? conversationBy.get(d.conversationId) : undefined;
    return {
      id: d.id,
      pipelineId: d.pipelineId,
      stageId: d.stageId,
      title: d.title,
      value: d.value,
      contact: {
        id: d.contactId,
        name: contact?.name ?? "",
        phone: contact?.phone ?? "",
        origin: contact?.origin ?? null,
      },
      conversationId: d.conversationId,
      assignedTo: d.assignedTo ? { id: d.assignedTo, name: nameBy.get(d.assignedTo) ?? "" } : null,
      tags: d.tags,
      fields: d.fields,
      origin: d.origin,
      aiHandling: conv?.aiHandling ?? false,
      handoff: presentHandoff(d.handoff),
      enteredStageAt: d.enteredStageAt.toISOString(),
      lastInteractionAt: conv?.lastMessageAt?.toISOString() ?? null,
      nextAppointment: nextAppointments.get(d.contactId) ?? null,
      unread: conv?.unread ?? 0,
      createdAt: d.createdAt.toISOString(),
    };
  });
}

export async function presentDeal(tx: Tx, id: string) {
  const rows = await tx.select().from(schema.deals).where(eq(schema.deals.id, id));
  const [deal] = await presentDeals(tx, rows);
  return deal;
}
