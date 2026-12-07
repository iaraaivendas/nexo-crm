import type { TimelineType, Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { authorNames } from "../inbox/present.ts";

const TIMELINE_LIMIT = 500;
const t = schema.timelineEvents;

type TimelineAuthor =
  | { type: "user"; id: string; name: string }
  | { type: "agent"; id: string; name: string }
  | { type: "contact" }
  | { type: "system" };

function presentTimelineAuthor(author: string, names: Map<string, string>): TimelineAuthor {
  if (author.startsWith("user:")) {
    return { type: "user", id: author.slice(5), name: names.get(author) ?? "Usuário removido" };
  }
  if (author.startsWith("agent:")) {
    return { type: "agent", id: author.slice(6), name: names.get(author) ?? "Agente" };
  }
  return author === "contact" ? { type: "contact" } : { type: "system" };
}

/** Quando o evento aconteceu: o resumo de mensagens vale pela última do dia. */
const happenedAt = sql`coalesce((${t.data}->>'lastAt')::timestamptz, ${t.occurredAt})`;

/** `TimelineEvent[]` do contrato, mais novos primeiro. */
export async function loadTimeline(
  tx: Tx,
  contact: { id: string; name: string },
  types: TimelineType[] | null,
) {
  const rows = await tx
    .select()
    .from(t)
    .where(and(eq(t.contactId, contact.id), types ? inArray(t.type, types) : undefined))
    .orderBy(sql`${happenedAt} desc`, sql`${t.id} desc`)
    .limit(TIMELINE_LIMIT);

  const cited = new Set<string>();
  for (const r of rows) {
    cited.add(r.author);
    if (r.type === "mensagem") {
      for (const a of Object.keys((r.data.authors as Record<string, number>) ?? {})) cited.add(a);
    }
    if (r.type === "atribuicao" && typeof r.data.to === "string") cited.add(`user:${r.data.to}`);
  }
  const names = await authorNames(tx, [...cited]);
  const firstName = contact.name.split(" ")[0] || contact.name;
  const nameOf = (author: string) =>
    author === "contact"
      ? firstName
      : author === "team_phone"
        ? "Celular da empresa"
        : (names.get(author) ?? (author.startsWith("agent:") ? "Agente" : "Usuário removido"));

  return rows.map((r) => {
    const base = {
      id: r.id,
      occurredAt: r.occurredAt.toISOString(),
      author: presentTimelineAuthor(r.author, names),
    };
    switch (r.type) {
      case "mensagem": {
        const authors = (r.data.authors as Record<string, number>) ?? {};
        const byName = new Map<string, number>();
        for (const [author, n] of Object.entries(authors)) {
          const name = nameOf(author);
          byName.set(name, (byName.get(name) ?? 0) + n);
        }
        return {
          ...base,
          occurredAt: String(r.data.lastAt ?? base.occurredAt),
          type: "mensagem" as const,
          data: {
            conversationId: r.data.conversationId,
            count: r.data.count,
            firstAt: r.data.firstAt,
            lastAt: r.data.lastAt,
            byAuthor: [...byName].map(([name, count]) => ({ name, count })),
            lastText: r.data.lastPreview ?? null,
          },
        };
      }
      case "atribuicao": {
        const to = typeof r.data.to === "string" ? r.data.to : null;
        return {
          ...base,
          type: "atribuicao" as const,
          data: { to: to ? { id: to, name: nameOf(`user:${to}`) } : null },
        };
      }
      case "etapa": {
        const { fromStageId: _from, toStageId: _to, ...data } = r.data;
        return { ...base, type: "etapa" as const, data };
      }
      case "sync":
        return { ...base, type: "sistema" as const, data: { text: String(r.data.text ?? "") } };
      default:
        return { ...base, type: r.type, data: r.data };
    }
  });
}
