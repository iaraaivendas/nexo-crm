import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CalendarDays,
  Hand,
  type LucideIcon,
  MessageSquare,
  Pencil,
  Settings2,
  Sparkles,
  UserRound,
} from "lucide-react";
import type { ReactNode } from "react";
import { STATUS_LABEL } from "../../features/agenda/status.ts";
import type { AppointmentStatus } from "../../features/agenda/types.ts";
import { editedFields } from "../../features/contacts/labels.ts";
import type { TimelineEvent } from "../../features/contacts/types.ts";
import { dayKey, formatDayMonth, formatLongDay, formatTime } from "../../lib/format.ts";
import { cn } from "../../lib/utils.ts";

type Tone = "ana" | "team" | "neutral";

function authorOf(e: TimelineEvent, contactName: string, meId: string | null) {
  switch (e.author.type) {
    case "user":
      return { name: e.author.id === meId ? "Você" : e.author.name, tone: "team" as Tone };
    case "agent":
      return { name: e.author.name, tone: "ana" as Tone };
    case "contact":
      return { name: contactName, tone: "neutral" as Tone };
    default:
      return { name: "Sistema", tone: "neutral" as Tone };
  }
}

const ICON: Record<TimelineEvent["type"], LucideIcon> = {
  mensagem: MessageSquare,
  etapa: ArrowRight,
  handoff: Hand,
  agendamento: CalendarDays,
  atribuicao: UserRound,
  edicao: Pencil,
  sistema: Settings2,
};

function StageChip({ stage }: { stage: { name: string; color: string } }) {
  return (
    <span className="chip chip-mute">
      <span className="dot" style={{ background: stage.color, width: 8, height: 8 }} />
      {stage.name}
    </span>
  );
}

function statusText(s: string): string {
  return STATUS_LABEL[s as AppointmentStatus] ?? s;
}

/** Título e detalhe de cada evento, no tom do layout ("Ana moveu para Qualificado"). */
function describe(
  e: TimelineEvent,
  who: string,
): { title: ReactNode; detail?: ReactNode; time?: string } {
  const strong = <strong className="tl-who">{who}</strong>;
  switch (e.type) {
    case "mensagem": {
      const range =
        e.data.firstAt === e.data.lastAt
          ? formatTime(e.data.firstAt)
          : `${formatTime(e.data.firstAt)}–${formatTime(e.data.lastAt)}`;
      return {
        title: (
          <>
            Conversa no WhatsApp · {e.data.count} {e.data.count === 1 ? "mensagem" : "mensagens"}
          </>
        ),
        time: range,
        detail: (
          <>
            {e.data.lastText ? <span className="tl-quote">“{e.data.lastText}”</span> : null}
            <span>
              {e.data.byAuthor.map((a) => `${a.name} ${a.count}`).join(" · ")}
              {" · "}
              <Link
                to="/caixa/$id"
                params={{ id: e.data.conversationId }}
                className="link link--sm"
              >
                abrir conversa
              </Link>
            </span>
          </>
        ),
      };
    }
    case "etapa":
      return {
        title: e.data.from ? (
          <>
            {strong} moveu para <StageChip stage={e.data.to} />
          </>
        ) : (
          <>
            {strong} criou o card em <StageChip stage={e.data.to} />
          </>
        ),
        detail:
          e.data.fromPipelineName || e.data.from || e.data.note ? (
            <span>
              {e.data.fromPipelineName
                ? `Do funil ${e.data.fromPipelineName} para ${e.data.pipelineName}`
                : e.data.from
                  ? `Saiu de ${e.data.from.name} · ${e.data.pipelineName}`
                  : null}
              {e.data.note ? ` · ${e.data.note}` : null}
            </span>
          ) : (
            <span>{e.data.pipelineName}</span>
          ),
      };
    case "handoff":
      return {
        title: e.data.active ? (
          <>
            {strong} passou o bastão{e.data.to ? ` para ${e.data.to}` : ""}
          </>
        ) : (
          <>{strong} encerrou o bastão</>
        ),
        detail:
          e.data.reason || e.data.preReserva ? (
            <span>
              {e.data.reason ? `Motivo: ${e.data.reason}` : null}
              {e.data.reason && e.data.preReserva ? " · " : null}
              {e.data.preReserva ? `pedido: ${e.data.preReserva}` : null}
            </span>
          ) : undefined,
      };
    case "agendamento": {
      const verb =
        e.data.action === "criado"
          ? "agendou"
          : e.data.action === "cancelado"
            ? "cancelou"
            : "alterou";
      return {
        title: (
          <>
            {strong} {verb} {e.data.subject.toLowerCase()} para {formatDayMonth(e.data.startsAt)},{" "}
            {formatTime(e.data.startsAt)}
          </>
        ),
        detail: (
          <span>
            {e.data.locationName} · {statusText(e.data.status)}
          </span>
        ),
      };
    }
    case "atribuicao":
      return {
        title: e.data.to ? (
          <>
            {strong} atribuiu a conversa a {e.data.to.name}
          </>
        ) : (
          <>{strong} tirou o responsável da conversa</>
        ),
      };
    case "edicao":
      return {
        title: (
          <>
            {strong} editou {editedFields(e.data.fields)}
          </>
        ),
      };
    case "sistema":
      // texto do sistema já é uma frase completa ("Contato criado pela primeira mensagem…")
      return {
        title:
          e.author.type === "system" ? (
            e.data.text
          ) : (
            <>
              {strong} {e.data.text}
            </>
          ),
      };
  }
}

/** Linha do tempo agrupada por dia, mais nova em cima. */
export function Timeline({
  events,
  contactName,
  meId,
  now = Date.now(),
}: {
  events: TimelineEvent[];
  contactName: string;
  meId: string | null;
  now?: number;
}) {
  const today = dayKey(now);
  const yesterday = dayKey(now - 86_400_000);
  const groups: { key: string; items: TimelineEvent[] }[] = [];
  for (const e of events) {
    const k = dayKey(e.occurredAt);
    const last = groups.at(-1);
    if (last && last.key === k) last.items.push(e);
    else groups.push({ key: k, items: [e] });
  }

  return (
    <div className="tl">
      {groups.map((g) => {
        const first = g.items[0]?.occurredAt ?? now;
        const long = formatLongDay(first);
        const label =
          g.key === today
            ? `Hoje · ${long.toLowerCase()}`
            : g.key === yesterday
              ? `Ontem · ${long.toLowerCase()}`
              : long;
        return (
          <section key={g.key} className="tl-day" aria-label={label}>
            <h3 className="label tl-day-label">{label}</h3>
            <ol className="tl-list">
              {g.items.map((e) => {
                const author = authorOf(e, contactName, meId);
                const Icon = e.author.type === "agent" ? Sparkles : ICON[e.type];
                const d = describe(e, author.name);
                return (
                  <li key={e.id} className="tl-ev">
                    <span className={cn("tl-ico", `tl-ico--${author.tone}`)} aria-hidden="true">
                      <Icon />
                    </span>
                    <div className="tl-body">
                      <div className="tl-title">
                        {d.title}{" "}
                        <span className="muted num">· {d.time ?? formatTime(e.occurredAt)}</span>
                      </div>
                      {d.detail ? <div className="tl-detail muted">{d.detail}</div> : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
