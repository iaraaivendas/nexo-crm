import { eq, sql } from "drizzle-orm";
import { organization } from "./schema/auth.ts";
import type { MessageType } from "./schema/messages.ts";
import { timelineEvents } from "./schema/timeline-events.ts";
import type { Tx } from "./with-org.ts";

const TYPE_LABELS: Record<MessageType, string> = {
  text: "Mensagem",
  image: "Foto",
  audio: "Áudio",
  video: "Vídeo",
  document: "Documento",
  sticker: "Figurinha",
  location: "Localização",
  contact: "Contato",
  other: "Mensagem",
};

/** Rótulo curto da mensagem para a lista de conversas e a linha do tempo. */
export function messagePreview(msg: { type: MessageType; text: string | null }): string {
  const text = msg.text?.trim();
  if (msg.type === "text" || msg.type === "location" || msg.type === "contact") {
    return (text || TYPE_LABELS[msg.type]).slice(0, 140);
  }
  return (text ? `${TYPE_LABELS[msg.type]}: ${text}` : TYPE_LABELS[msg.type]).slice(0, 140);
}

export async function orgTimezone(tx: Tx, organizationId: string): Promise<string> {
  const [org] = await tx
    .select({ timezone: organization.timezone })
    .from(organization)
    .where(eq(organization.id, organizationId));
  return org?.timezone ?? "America/Sao_Paulo";
}

/** Data local (AAAA-MM-DD) no fuso da organização. */
const localDay = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

/**
 * Linha do tempo: um resumo de mensagens por conversa e dia (não uma linha por
 * mensagem), com contagem por direção e por autor.
 */
export async function recordMessageTimeline(
  tx: Tx,
  input: {
    organizationId: string;
    contactId: string;
    conversationId: string;
    direction: "in" | "out";
    author: string;
    sentAt: Date;
    preview: string;
    timeZone: string;
  },
): Promise<void> {
  const t = timelineEvents;
  const inbound = input.direction === "in" ? 1 : 0;
  const at = input.sentAt.toISOString();
  await tx
    .insert(t)
    .values({
      organizationId: input.organizationId,
      contactId: input.contactId,
      type: "mensagem",
      author: "system",
      data: {
        conversationId: input.conversationId,
        count: 1,
        in: inbound,
        out: 1 - inbound,
        authors: { [input.author]: 1 },
        firstAt: at,
        lastAt: at,
        lastPreview: input.preview,
      },
      occurredAt: input.sentAt,
      dedupeKey: `mensagem:${input.conversationId}:${localDay(input.sentAt, input.timeZone)}`,
    })
    .onConflictDoUpdate({
      target: [t.organizationId, t.dedupeKey],
      set: {
        data: sql`jsonb_set(
          ${t.data} || jsonb_build_object(
            'count', coalesce((${t.data}->>'count')::int, 0) + 1,
            'in', coalesce((${t.data}->>'in')::int, 0) + ${inbound}::int,
            'out', coalesce((${t.data}->>'out')::int, 0) + ${1 - inbound}::int,
            'lastAt', excluded.data->'lastAt',
            'lastPreview', excluded.data->'lastPreview'
          ),
          array['authors', ${input.author}::text],
          to_jsonb(coalesce((${t.data}->'authors'->>${input.author}::text)::int, 0) + 1),
          true
        )`,
        updatedAt: new Date(),
      },
    });
}
