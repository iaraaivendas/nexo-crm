import { AlertTriangle, RefreshCw } from "lucide-react";
import { type CSSProperties, useLayoutEffect, useMemo, useRef } from "react";
import { STATUS_LABEL } from "../../features/agenda/status.ts";
import type { Appointment, GoogleBlock, Location } from "../../features/agenda/types.ts";
import { type DayKey, startOfDayIso, weekday } from "../../lib/dates.ts";
import { countLabel, dayKey, firstName, formatLongDay, formatTime } from "../../lib/format.ts";
import { cn } from "../../lib/utils.ts";
import {
  byDay,
  closedRanges,
  HOUR_PX,
  hourBounds,
  minToHm,
  minuteOfDay,
  openRanges,
  placeInLanes,
  WEEKDAYS_SHORT,
} from "./calendar-model.ts";

export interface CalendarProps {
  items: Appointment[];
  blocks: GoogleBlock[];
  locations: Location[];
  locationId?: string;
  today: DayKey;
  now: number;
  proName: (id: string) => string;
  onOpen: (a: Appointment) => void;
  onSlot: (day: DayKey, time: string) => void;
  onDay: (day: DayKey) => void;
}

/** Descrição completa de um agendamento, para leitor de tela. */
export function describeAppointment(a: Appointment): string {
  const sync =
    a.sync?.status === "erro"
      ? ", não chegou ao Google"
      : a.sync?.status === "pendente"
        ? ", enviando ao Google"
        : "";
  return `${a.contact.name}, ${a.subject}, ${formatTime(a.startsAt)} às ${formatTime(a.endsAt)}, ${
    STATUS_LABEL[a.status]
  }, ${a.location.name}, com ${a.professional.name}${sync}`;
}

function SyncMark({ a }: { a: Appointment }) {
  if (a.sync?.status === "erro")
    return <AlertTriangle className="ev-sync ev-sync--err" aria-hidden="true" />;
  if (a.sync?.status === "pendente") return <RefreshCw className="ev-sync" aria-hidden="true" />;
  return null;
}

type Entry =
  | { kind: "appt"; a: Appointment; start: number; end: number }
  | { kind: "block"; b: GoogleBlock; start: number; end: number };

/** Vista de dia ou semana: colunas por dia, horas na lateral (CSS grid). */
export function TimeGrid({ days, ...p }: CalendarProps & { days: DayKey[] }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { startHour, endHour } = useMemo(
    () => hourBounds(p.locations, p.items),
    [p.locations, p.items],
  );
  const perDay = useMemo(() => {
    const map = new Map<DayKey, Entry[]>();
    const push = (k: DayKey, e: Entry) => {
      const list = map.get(k);
      if (list) list.push(e);
      else map.set(k, [e]);
    };
    for (const a of p.items) {
      const start = minuteOfDay(a.startsAt);
      push(dayKey(a.startsAt), {
        kind: "appt",
        a,
        start,
        end: Math.min(24 * 60, start + a.durationMin),
      });
    }
    for (const b of p.blocks) {
      const k = dayKey(b.start);
      const start = minuteOfDay(b.start);
      const end =
        dayKey(b.end) === k ? minuteOfDay(b.end) : 24 * 60; /* bloco que passa da meia-noite */
      push(k, { kind: "block", b, start, end: Math.max(end, start + 15) });
    }
    return map;
  }, [p.items, p.blocks]);

  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);

  // ao trocar de período: rola até a hora atual (hoje visível) ou até o primeiro item
  const first = days[0];
  // biome-ignore lint/correctness/useExhaustiveDependencies: só quando o período muda
  useLayoutEffect(() => {
    const el = scrollRef.current?.closest<HTMLElement>(".agenda-body");
    if (!el) return;
    let min: number | null = null;
    if (days.includes(p.today)) min = minuteOfDay(new Date().toISOString()) - 60;
    else {
      const starts = days.flatMap((d) => (perDay.get(d) ?? []).map((e) => e.start));
      if (starts.length) min = Math.min(...starts) - 30;
    }
    el.scrollTop = min === null ? 0 : Math.max(0, ((min - startHour * 60) / 60) * HOUR_PX);
  }, [first, days.length]);
  const style = {
    "--days": days.length,
    "--hour": `${HOUR_PX}px`,
    "--grid-h": `${(endHour - startHour) * HOUR_PX}px`,
  } as CSSProperties;

  return (
    <div className={cn("agrid", days.length === 1 && "agrid--day")} style={style} ref={scrollRef}>
      <div className="agrid-head">
        <span className="agrid-corner" aria-hidden="true" />
        {days.map((d) => {
          const isToday = d === p.today;
          const label = `${WEEKDAYS_SHORT[weekday(d)]}${isToday ? " · hoje" : ""}`;
          return days.length === 1 ? (
            <div key={d} className={cn("agrid-dayhead", isToday && "is-today")}>
              <span className="label">{label}</span>
              <span className="agrid-daynum num">{Number(d.slice(8))}</span>
            </div>
          ) : (
            <button
              key={d}
              type="button"
              className={cn("agrid-dayhead", isToday && "is-today")}
              onClick={() => p.onDay(d)}
              aria-label={`Ver o dia ${formatLongDay(startOfDayIso(d))}`}
            >
              <span className="label">{label}</span>
              <span className="agrid-daynum num">{Number(d.slice(8))}</span>
            </button>
          );
        })}
      </div>
      <div className="agrid-body">
        <div className="agrid-hours" aria-hidden="true">
          {hours.map((h) => (
            <span key={h} className="agrid-hour num">
              {minToHm(h * 60)}
            </span>
          ))}
        </div>
        {days.map((d) => (
          <DayColumn
            key={d}
            day={d}
            entries={perDay.get(d) ?? []}
            startMin={startHour * 60}
            endMin={endHour * 60}
            p={{ ...p, wide: days.length === 1 }}
          />
        ))}
      </div>
    </div>
  );
}

function DayColumn({
  day,
  entries,
  startMin,
  endMin,
  p,
}: {
  day: DayKey;
  entries: Entry[];
  startMin: number;
  endMin: number;
  p: CalendarProps & { wide: boolean };
}) {
  const ghostRef = useRef<HTMLSpanElement>(null);
  const placed = useMemo(() => placeInLanes(entries, (e) => e), [entries]);
  const closed = useMemo(
    () => closedRanges(openRanges(p.locations, day, p.locationId), startMin, endMin),
    [p.locations, p.locationId, day, startMin, endMin],
  );
  const y = (min: number) => ((min - startMin) / 60) * HOUR_PX;
  const isToday = day === p.today;
  const nowMin = isToday ? minuteOfDay(new Date(p.now).toISOString()) : -1;
  const count = entries.filter((e) => e.kind === "appt").length;

  const slotAt = (offsetY: number) => {
    const min = startMin + Math.floor(offsetY / (HOUR_PX / 2)) * 30;
    return Math.max(startMin, Math.min(endMin - 30, min));
  };

  return (
    <section
      className={cn("agrid-col", isToday && "is-today")}
      aria-label={`${formatLongDay(startOfDayIso(day))}: ${countLabel(count, "agendamento", "agendamentos")}`}
    >
      {closed.map((c) => (
        <span
          key={c.start}
          className="agrid-closed"
          style={{ top: y(c.start), height: y(c.end) - y(c.start) }}
          aria-hidden="true"
        />
      ))}
      {/* clique num horário vazio abre o formulário já com dia e hora (teclado: botão "Novo agendamento") */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="agrid-hit"
        onPointerMove={(e) => {
          const g = ghostRef.current;
          if (!g || e.pointerType !== "mouse") return;
          const min = slotAt(e.nativeEvent.offsetY);
          g.style.transform = `translateY(${y(min)}px)`;
          g.textContent = `+ ${minToHm(min)}`;
          g.dataset.show = "true";
        }}
        onPointerLeave={() => {
          if (ghostRef.current) ghostRef.current.dataset.show = "false";
        }}
        onClick={(e) => p.onSlot(day, minToHm(slotAt(e.nativeEvent.offsetY)))}
      />
      <span ref={ghostRef} className="agrid-ghost num" data-show="false" aria-hidden="true" />
      {nowMin >= startMin && nowMin <= endMin ? (
        <span className="agrid-now" style={{ top: y(nowMin) }} aria-hidden="true" />
      ) : null}
      {placed.map((pl) => {
        const top = y(Math.max(pl.start, startMin)) + 2;
        const height = Math.max(y(Math.min(pl.end, endMin)) - top - 2, 22);
        const style = {
          top,
          height,
          left: `calc(${(pl.lane / pl.lanes) * 100}% + 3px)`,
          width: `calc(${100 / pl.lanes}% - 6px)`,
        };
        if (pl.item.kind === "block") {
          const b = pl.item.b;
          return (
            <div
              key={b.id}
              className="ev ev-google"
              style={style}
              title={`${b.title} · Google de ${p.proName(b.professionalId)} (só leitura)`}
            >
              <strong className="ellipsis">Google · ocupado</strong>
              <span className="ellipsis">
                {b.title} · {firstName(p.proName(b.professionalId))}
              </span>
            </div>
          );
        }
        const a = pl.item.a;
        // faixa estreita (sobreposição na semana): primeiro nome e hora
        const narrow = pl.lanes > 1 && !p.wide;
        const label = describeAppointment(a);
        return (
          <button
            key={a.id}
            type="button"
            className={cn(
              "ev",
              `ev-${a.status}`,
              height < 40 ? "ev--short" : height < 58 && "ev--two",
            )}
            style={style}
            onClick={() => p.onOpen(a)}
            aria-label={label}
            title={label}
            data-appointment={a.id}
          >
            <strong className="ellipsis">
              {narrow ? firstName(a.contact.name) : a.contact.name}
            </strong>
            <span className="ellipsis">
              {formatTime(a.startsAt)}
              {narrow ? "" : ` · ${a.subject}`}
            </span>
            <span className="ellipsis ev-more">
              {firstName(a.professional.name)} · {a.location.name}
            </span>
            <SyncMark a={a} />
          </button>
        );
      })}
    </section>
  );
}

/** Vista do mês: semanas inteiras, até três itens por dia e "+n". */
export function MonthGrid({
  days,
  month,
  ...p
}: CalendarProps & { days: DayKey[]; month: string }) {
  const map = useMemo(() => byDay(p.items), [p.items]);
  const blocksByDay = useMemo(() => {
    const m = new Map<DayKey, GoogleBlock[]>();
    for (const b of p.blocks) {
      const k = dayKey(b.start);
      m.set(k, [...(m.get(k) ?? []), b]);
    }
    return m;
  }, [p.blocks]);
  const weeks = Array.from({ length: Math.ceil(days.length / 7) }, (_, i) =>
    days.slice(i * 7, i * 7 + 7),
  );
  return (
    <div className="amonth">
      <div className="amonth-head" aria-hidden="true">
        {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
          <span key={wd} className="label amonth-wd">
            {WEEKDAYS_SHORT[wd]}
          </span>
        ))}
      </div>
      <div className="amonth-grid">
        {weeks.flat().map((d) => {
          const appts = map.get(d) ?? [];
          const blocks = blocksByDay.get(d) ?? [];
          const merged = [
            ...appts.map((a) => ({ t: a.startsAt, a, b: null })),
            ...blocks.map((b) => ({ t: b.start, a: null, b })),
          ].sort((x, y) => x.t.localeCompare(y.t));
          const shown = merged.slice(0, 3);
          const more = merged.length - shown.length;
          const out = !d.startsWith(month);
          return (
            <div
              key={d}
              className={cn("amonth-cell", out && "is-out", d === p.today && "is-today")}
            >
              <button
                type="button"
                className="amonth-day num"
                onClick={() => p.onDay(d)}
                aria-label={`${formatLongDay(startOfDayIso(d))}: ${countLabel(
                  appts.length,
                  "agendamento",
                  "agendamentos",
                )}. Ver o dia`}
              >
                {Number(d.slice(8))}
              </button>
              <ul className="amonth-list">
                {shown.map((x) =>
                  x.a ? (
                    <li key={x.a.id}>
                      <button
                        type="button"
                        className={cn("mev", `ev-${x.a.status}`)}
                        onClick={() => p.onOpen(x.a)}
                        aria-label={describeAppointment(x.a)}
                      >
                        <span className="num">{formatTime(x.a.startsAt)}</span>
                        <span className="ellipsis">{firstName(x.a.contact.name)}</span>
                      </button>
                    </li>
                  ) : x.b ? (
                    <li key={x.b.id} className="mev ev-google" title={`${x.b.title} (Google)`}>
                      <span className="num">{formatTime(x.b.start)}</span>
                      <span className="ellipsis">Google</span>
                    </li>
                  ) : null,
                )}
              </ul>
              {more > 0 ? (
                <button type="button" className="amonth-more" onClick={() => p.onDay(d)}>
                  +{more} {more === 1 ? "outro" : "outros"}
                </button>
              ) : null}
              {appts.length ? (
                <span className="amonth-dots" aria-hidden="true">
                  {appts.slice(0, 4).map((a) => (
                    <i key={a.id} className={`ev-${a.status}`} />
                  ))}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Vista em lista, agrupada por dia (links do Painel com `from`/`to`). */
export function AgendaList({ days, ...p }: CalendarProps & { days: DayKey[] }) {
  const map = useMemo(() => byDay(p.items), [p.items]);
  const withItems = days.filter((d) => map.has(d));
  return (
    <div className="alist">
      {withItems.map((d) => {
        const list = map.get(d) ?? [];
        return (
          <section key={d} className="alist-day" aria-labelledby={`alist-${d}`}>
            <h2 id={`alist-${d}`} className="alist-date">
              {formatLongDay(startOfDayIso(d))}
              {d === p.today ? " · hoje" : ""}
              <span className="muted num"> · {list.length}</span>
            </h2>
            <ul>
              {list.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    className="alist-row"
                    onClick={() => p.onOpen(a)}
                    data-appointment={a.id}
                  >
                    <span className="alist-time num">
                      {formatTime(a.startsAt)}
                      <span className="muted">{formatTime(a.endsAt)}</span>
                    </span>
                    <span className={cn("alist-bar", `ev-${a.status}`)} aria-hidden="true" />
                    <span className="alist-main">
                      <strong className="ellipsis">{a.contact.name}</strong>
                      <span className="muted ellipsis">
                        {a.subject} · {a.location.name} · {firstName(a.professional.name)}
                      </span>
                    </span>
                    <span className="alist-end">
                      <SyncMark a={a} />
                      {a.sync?.status === "erro" ? (
                        <span className="sr-only">Não chegou ao Google.</span>
                      ) : null}
                      <span className={cn("chip chip-ev", `ev-${a.status}`)}>
                        {STATUS_LABEL[a.status]}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
