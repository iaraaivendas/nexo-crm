import type { Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import { desc, eq, sql } from "drizzle-orm";

type ContactRow = typeof schema.contacts.$inferSelect;

/** `ContactDetail` do contrato; módulo IA (Task 25) e agenda (Task 27) entram depois. */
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
    ai: null,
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
    appointments: [],
  };
}
