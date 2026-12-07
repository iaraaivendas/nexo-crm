import type { Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import {
  and,
  arrayContains,
  count,
  desc,
  eq,
  exists,
  gte,
  ilike,
  lt,
  or,
  type SQL,
  sql,
} from "drizzle-orm";

export interface ContactFilters {
  q?: string;
  tag?: string;
  stageId?: string;
  origin?: string;
  from?: string;
  to?: string;
}

const c = schema.contacts;
const cv = schema.conversations;

/** Escapa `%`, `_` e `\` para ILIKE. */
export const likeEscape = (s: string) => s.replace(/[\\%_]/g, "\\$&");

function filterSql(f: ContactFilters): SQL | undefined {
  const where: (SQL | undefined)[] = [];
  if (f.q) {
    const like = `%${likeEscape(f.q)}%`;
    const digits = f.q.replace(/\D/g, "");
    where.push(
      or(
        ilike(c.name, like),
        ilike(c.email, like),
        digits.length >= 3 ? ilike(c.phone, `%${digits}%`) : undefined,
      ),
    );
  }
  if (f.tag) where.push(arrayContains(c.tags, [f.tag]));
  if (f.origin) where.push(eq(c.origin, f.origin));
  if (f.from) where.push(gte(c.createdAt, new Date(f.from)));
  if (f.to) where.push(lt(c.createdAt, new Date(f.to)));
  if (f.stageId) {
    where.push(
      exists(
        sql`(select 1 from ${schema.deals} where ${schema.deals.contactId} = ${c.id} and ${schema.deals.stageId} = ${f.stageId})`,
      ),
    );
  }
  return and(...where);
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

/** `{ items: ContactSummary[], total }`: mais recentes na conversa primeiro. */
export async function loadContactList(
  tx: Tx,
  filters: ContactFilters,
  page: { limit: number; offset: number },
) {
  const where = filterSql(filters);
  const lastMessageAt = sql<
    string | null
  >`(select max(${cv.lastMessageAt}) from ${cv} where ${cv.contactId} = ${c.id})`;
  const [rows, [total]] = await Promise.all([
    tx
      .select({ contact: c, lastMessageAt })
      .from(c)
      .where(where)
      .orderBy(sql`${lastMessageAt} desc nulls last`, desc(c.createdAt), desc(c.id))
      .limit(page.limit)
      .offset(page.offset),
    tx.select({ n: count() }).from(c).where(where),
  ]);
  const deals = await schema.latestDealsByContact(
    tx,
    rows.map((r) => r.contact.id),
  );
  return {
    items: rows.map(({ contact, lastMessageAt: last }) => ({
      id: contact.id,
      name: contact.name,
      phone: contact.phone ?? "",
      email: contact.email,
      origin: contact.origin,
      tags: contact.tags,
      avatarUrl: contact.avatarUrl,
      createdAt: contact.createdAt.toISOString(),
      lastMessageAt: iso(last),
      deal: deals.get(contact.id) ?? null,
    })),
    total: total?.n ?? 0,
  };
}
