import { Link } from "@tanstack/react-router";
import { Bot, Hand } from "lucide-react";
import type { ConversationSummary } from "../../features/conversations/types.ts";
import { firstName, formatListTime, formatWaiting } from "../../lib/format.ts";
import type { CaixaSearch } from "../../lib/search.ts";
import { cn } from "../../lib/utils.ts";
import { Avatar } from "../avatar.tsx";
import { previewText } from "./labels.ts";

/** Lista da caixa: ordenada pela última mensagem, com contador de não lidas e o estado de cada conversa. */
export function ConversationList({
  items,
  activeId,
  search,
  meId,
  now,
}: {
  items: ConversationSummary[];
  activeId: string | null;
  search: CaixaSearch;
  meId: string | null;
  now: number;
}) {
  return (
    <ul className="conv-list">
      {items.map((c, i) => (
        <li key={c.id}>
          <ConversationItem
            c={c}
            active={c.id === activeId}
            search={search}
            meId={meId}
            now={now}
            first={i === 0}
          />
        </li>
      ))}
    </ul>
  );
}

export function conversationTone(
  c: Pick<ConversationSummary, "aiHandling" | "handoff" | "awaitingSince">,
) {
  if (c.aiHandling) return "ana" as const;
  if (c.handoff?.active || c.awaitingSince) return "warn" as const;
  return "neutral" as const;
}

function ConversationItem({
  c,
  active,
  search,
  meId,
  now,
  first,
}: {
  c: ConversationSummary;
  active: boolean;
  search: CaixaSearch;
  meId: string | null;
  now: number;
  first: boolean;
}) {
  const unread = c.unread > 0;
  const mine = c.assignedTo?.id === meId;
  return (
    <Link
      to="/caixa/$id"
      params={{ id: c.id }}
      search={search}
      className={cn("conv", unread && "conv--unread")}
      aria-current={active ? "true" : undefined}
      data-first-item={first ? "" : undefined}
    >
      <Avatar name={c.contact.name} tone={conversationTone(c)} size={40} />
      <span className="conv-main">
        <span className="conv-row">
          <strong className="conv-name ellipsis">{c.contact.name}</strong>
          <span className="conv-time num">{formatListTime(c.lastMessageAt, now)}</span>
        </span>
        <span className="conv-row">
          <span className="conv-preview ellipsis">{previewText(c.lastMessage, meId)}</span>
          {unread ? (
            <span className="conv-count num">
              {c.unread > 99 ? "99+" : c.unread}
              <span className="sr-only"> não lidas</span>
            </span>
          ) : null}
        </span>
        <span className="conv-chips">
          {c.aiHandling ? (
            <span className="chip chip-ana">
              <Bot aria-hidden="true" />
              Ana está atendendo
            </span>
          ) : c.handoff?.active ? (
            <span className="chip chip-hand">
              <Hand aria-hidden="true" />
              {c.handoff.to ? `Passou para ${c.handoff.to}` : "Passou o bastão"}
            </span>
          ) : null}
          {c.awaitingSince ? (
            <span className="chip chip-mute">
              {mine ? "Aguardando você" : "Aguardando"} · {formatWaiting(c.awaitingSince, now)}
            </span>
          ) : null}
          {c.deal ? (
            <span className="chip chip-mute">
              <span
                className="dot dot--sm"
                style={{ background: c.deal.stageColor }}
                aria-hidden="true"
              />
              {c.deal.stageName}
            </span>
          ) : null}
          {c.assignedTo ? (
            <Avatar
              name={c.assignedTo.name}
              size={20}
              tone="nav"
              label={`Atribuída a ${mine ? "você" : firstName(c.assignedTo.name)}`}
            />
          ) : null}
        </span>
      </span>
    </Link>
  );
}
