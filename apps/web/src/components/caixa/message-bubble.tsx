import { Bot, Check, CheckCheck, CircleAlert, Clock3, Smartphone } from "lucide-react";
import type { Message, MessageStatus } from "../../features/conversations/types.ts";
import { formatTime } from "../../lib/format.ts";
import { cn } from "../../lib/utils.ts";
import { Button } from "../ui/button.tsx";
import { authorLabel, STATUS_TEXT } from "./labels.ts";
import { MediaView } from "./media-view.tsx";

const STATUS_ICON: Record<MessageStatus, typeof Check> = {
  enviando: Clock3,
  enviada: Check,
  entregue: CheckCheck,
  lida: CheckCheck,
  falhou: CircleAlert,
};

function StatusMark({ status }: { status: MessageStatus }) {
  const Icon = STATUS_ICON[status];
  return (
    <span className={cn("msg-status", `msg-status--${status}`)}>
      <Icon aria-hidden="true" />
      {STATUS_TEXT[status]}
    </span>
  );
}

/** Bolha por autor: contato (branca, à esquerda), Ana (verde), celular da clínica (cinza), equipe (escura). */
export function MessageBubble({
  message: m,
  meId,
  onRetry,
  retrying,
}: {
  message: Message;
  meId: string | null;
  onRetry: () => void;
  retrying: boolean;
}) {
  const kind =
    m.direction === "in"
      ? "in"
      : m.author.type === "agent"
        ? "ana"
        : m.author.type === "team_phone"
          ? "phone"
          : "user";
  const sender = authorLabel(m.author, meId);
  const hasMedia = m.type !== "text";
  return (
    <div
      className={cn("msg", m.direction === "in" ? "msg--in" : "msg--out")}
      data-status={m.status ?? undefined}
    >
      <div
        className={cn(
          "bubble",
          `bubble--${kind}`,
          hasMedia && "bubble--media",
          m.status === "falhou" && "bubble--failed",
        )}
      >
        {hasMedia ? <MediaView message={m} sender={sender} /> : null}
        {m.text ? <p className="bubble-text">{m.text}</p> : null}
      </div>
      <div className="msg-meta">
        {kind === "ana" ? (
          <span className="chip chip-ana">
            <Bot aria-hidden="true" />
            {sender}
          </span>
        ) : kind === "phone" ? (
          <span className="chip chip-mute">
            <Smartphone aria-hidden="true" />
            {sender}
          </span>
        ) : kind === "user" ? (
          <span>{sender}</span>
        ) : null}
        <time className="num" dateTime={m.sentAt}>
          {formatTime(m.sentAt)}
        </time>
        {m.direction === "out" && m.status ? <StatusMark status={m.status} /> : null}
      </div>
      {m.status === "falhou" ? (
        <div className="msg-failed" role="alert">
          <span>{m.error ?? "A mensagem não saiu."}</span>
          <Button size="sm" onClick={onRetry} disabled={retrying}>
            Tentar de novo
          </Button>
        </div>
      ) : null}
    </div>
  );
}
