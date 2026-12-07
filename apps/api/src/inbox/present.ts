import type { Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import type { Storage } from "@nexo/storage";
import { inArray } from "drizzle-orm";

export type AuthorView =
  | { type: "contact" }
  | { type: "team_phone" }
  | { type: "user"; id: string; name: string }
  | { type: "agent"; id: string; name: string };

type MessageRow = typeof schema.messages.$inferSelect;

/** Nomes dos usuários e agentes citados como autor (`user:<id>`, `agent:<id>`). */
export async function authorNames(tx: Tx, authors: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const ids = (prefix: string) => [
    ...new Set(authors.filter((a) => a.startsWith(prefix)).map((a) => a.slice(prefix.length))),
  ];
  const userIds = ids("user:");
  const agentIds = ids("agent:");
  if (userIds.length > 0) {
    const rows = await tx
      .select({ id: schema.user.id, name: schema.user.name })
      .from(schema.user)
      .where(inArray(schema.user.id, userIds));
    for (const r of rows) names.set(`user:${r.id}`, r.name);
  }
  if (agentIds.length > 0) {
    const rows = await tx
      .select({ id: schema.agents.id, name: schema.agents.name })
      .from(schema.agents)
      .where(inArray(schema.agents.id, agentIds));
    for (const r of rows) names.set(`agent:${r.id}`, r.name);
  }
  return names;
}

export function presentAuthor(author: string, names: Map<string, string>): AuthorView {
  if (author.startsWith("user:")) {
    return { type: "user", id: author.slice(5), name: names.get(author) ?? "Usuário removido" };
  }
  if (author.startsWith("agent:")) {
    return { type: "agent", id: author.slice(6), name: names.get(author) ?? "Agente" };
  }
  return author === "team_phone" ? { type: "team_phone" } : { type: "contact" };
}

export async function presentMessages(tx: Tx, storage: Storage, rows: MessageRow[]) {
  const names = await authorNames(
    tx,
    rows.map((r) => r.author),
  );
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      conversationId: r.conversationId,
      direction: r.direction,
      author: presentAuthor(r.author, names),
      type: r.type,
      text: r.text,
      media: r.mediaMime
        ? {
            url:
              r.mediaKey && r.mediaStatus === "pronta"
                ? await storage.getSignedUrl(r.mediaKey)
                : null,
            mimetype: r.mediaMime,
            fileName: r.mediaFileName,
            size: r.mediaSize,
            durationSec:
              typeof r.meta?.durationSec === "number" ? (r.meta.durationSec as number) : null,
          }
        : null,
      status: r.status,
      error: r.error,
      sentAt: r.sentAt.toISOString(),
    })),
  );
}

export type MessageView = Awaited<ReturnType<typeof presentMessages>>[number];
