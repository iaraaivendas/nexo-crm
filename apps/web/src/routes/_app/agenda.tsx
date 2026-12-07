import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarX2, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AppointmentDialog,
  type AppointmentDraft,
} from "../../components/agenda/appointment-dialog.tsx";
import { AgendaList, MonthGrid, TimeGrid } from "../../components/agenda/calendar.tsx";
import {
  daysBetween,
  hoursSummary,
  monthStart,
  rangeTitle,
  shiftDate,
  shortDay,
  viewRange,
  WEEKDAYS_SHORT,
} from "../../components/agenda/calendar-model.ts";
import { AgendaFilters } from "../../components/agenda/filters.tsx";
import { EmptyState, ErrorState } from "../../components/states.tsx";
import { Button } from "../../components/ui/button.tsx";
import { SoftText } from "../../components/ui/motion-text.tsx";
import { Reveal } from "../../components/ui/reveal.tsx";
import { SlidingTabs, type TabItem } from "../../components/ui/tabs.tsx";
import { toast } from "../../components/ui/toast.tsx";
import { useAppointments, useLocations } from "../../features/agenda/api.ts";
import type { Appointment } from "../../features/agenda/types.ts";
import { useSession } from "../../features/auth/api.ts";
import { useGoogleLink } from "../../features/google/api.ts";
import { useMembers } from "../../features/members/api.ts";
import { useMedia } from "../../hooks/use-media.ts";
import { useNow } from "../../hooks/use-now.ts";
import { addDays, type DayKey, diffDays, rangeToApi, weekday } from "../../lib/dates.ts";
import { countLabel, dayKey, formatAgo, formatTime } from "../../lib/format.ts";
import { type AgendaSearch, type AgendaView, validateAgendaSearch } from "../../lib/search.ts";
import { cn } from "../../lib/utils.ts";

export const Route = createFileRoute("/_app/agenda")({
  validateSearch: validateAgendaSearch,
  component: AgendaPage,
});

const VIEW_TABS: TabItem<AgendaView>[] = [
  { value: "dia", label: "Dia" },
  { value: "semana", label: "Semana" },
  { value: "mes", label: "Mês" },
  { value: "lista", label: "Lista" },
];
const NARROW = "(max-width: 767.98px)";

function AgendaPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const session = useSession();
  const narrow = useMedia(NARROW);
  const now = useNow(60_000);
  const today = dayKey(now);

  const view: AgendaView =
    search.view ?? (search.from && search.to ? "lista" : narrow ? "dia" : "semana");
  const date = search.date ?? search.from ?? today;
  const range = viewRange(view, date, search.from, search.to);
  // na vista de dia a busca pega a semana: a faixa de dias mostra quantos há em cada um
  const fetchRange = view === "dia" ? viewRange("semana", date) : range;

  const members = useMembers();
  const locations = useLocations();
  const google = useGoogleLink();
  const appts = useAppointments({
    ...rangeToApi(fetchRange.from, fetchRange.to),
    professionalId: search.professionalId,
    locationId: search.locationId,
    status: search.status,
  });

  const setSearch = (next: Partial<AgendaSearch>) =>
    void navigate({ search: (prev: AgendaSearch) => ({ ...prev, ...next }), replace: true });

  /* formulário: novo (com rascunho) ou edição (id) */
  const [dialog, setDialog] = useState<{
    open: boolean;
    id: string | null;
    draft: AppointmentDraft;
    key: number;
  }>({ open: false, id: null, draft: {}, key: 0 });
  const openNew = (draft: AppointmentDraft) =>
    setDialog((d) => ({
      open: true,
      id: null,
      key: d.key + 1,
      draft: {
        professionalId: search.professionalId,
        locationId: search.locationId,
        ...draft,
      },
    }));

  // `?novo=1&contactId&dealId` (conversa, card, ficha) abre o formulário uma vez e sai da URL
  const { novo, contactId, dealId } = search;
  // biome-ignore lint/correctness/useExhaustiveDependencies: consome o pedido da URL uma vez
  useEffect(() => {
    if (!novo) return;
    openNew({ contactId, dealId });
    void navigate({
      search: (prev: AgendaSearch) => ({
        ...prev,
        novo: undefined,
        contactId: undefined,
        dealId: undefined,
      }),
      replace: true,
    });
  }, [novo, contactId, dealId]);

  const all = appts.data?.items ?? [];
  const lastEditing = useRef<Appointment | null>(null);
  const found = dialog.id ? all.find((a) => a.id === dialog.id) : undefined;
  if (found) lastEditing.current = found;
  const editing = dialog.id ? (found ?? lastEditing.current) : null;

  const proNames = useMemo(
    () => new Map((members.data ?? []).map((m) => [m.userId, m.name])),
    [members.data],
  );
  const proName = (id: string) => proNames.get(id) ?? "profissional";

  const visible = useMemo(() => {
    if (view !== "dia") return all;
    return all.filter((a) => dayKey(a.startsAt) === date);
  }, [all, view, date]);
  const blocks = useMemo(() => {
    const list = appts.data?.googleBlocks ?? [];
    return view === "dia" ? list.filter((b) => dayKey(b.start) === date) : list;
  }, [appts.data, view, date]);
  const counted = visible.filter((a) => a.status !== "cancelado").length;

  const days = daysBetween(range.from, range.to);
  const title = rangeTitle(view, date, range.from, range.to);
  const step = (dir: 1 | -1) => {
    if (view === "lista" && search.from && search.to) {
      const span = diffDays(search.to, search.from) + 1;
      setSearch({
        from: addDays(search.from, span * dir),
        to: addDays(search.to, span * dir),
        date: undefined,
      });
    } else setSearch({ date: shiftDate(view, date, dir), from: undefined, to: undefined });
  };

  const calendarProps = {
    items: visible,
    blocks,
    locations: locations.data ?? [],
    locationId: search.locationId,
    today,
    now,
    proName,
    onOpen: (a: Appointment) => setDialog((d) => ({ ...d, open: true, id: a.id, key: d.key + 1 })),
    onSlot: (day: DayKey, time: string) => openNew({ date: day, time }),
    onDay: (day: DayKey) => setSearch({ view: "dia", date: day, from: undefined, to: undefined }),
  };

  const filtered = Boolean(search.locationId || search.professionalId || search.status);
  let body: React.ReactNode;
  if (appts.isError) body = <ErrorState error={appts.error} onRetry={() => void appts.refetch()} />;
  else if (view === "mes")
    body = <MonthGrid {...calendarProps} days={days} month={monthStart(date).slice(0, 7)} />;
  else if (view === "lista")
    body = visible.length ? (
      <AgendaList {...calendarProps} days={days} />
    ) : (
      <EmptyState
        icon={CalendarX2}
        title="Nenhum agendamento nesse período"
        text={
          filtered
            ? "Tire algum filtro ou veja outro período."
            : "Use as setas para ver outro período."
        }
        action={
          <Button variant="primary" onClick={() => openNew({})}>
            Criar agendamento
          </Button>
        }
      />
    );
  else body = <TimeGrid {...calendarProps} days={view === "dia" ? [date] : days} />;

  const selectedLocation = (locations.data ?? []).find((l) => l.id === search.locationId);
  const hoursLocations = selectedLocation ? [selectedLocation] : (locations.data ?? []);

  return (
    <div className="agenda">
      <header className="agenda-head">
        <h1 className="page-title">Agenda</h1>
        <div className="agenda-nav">
          <Button
            size="icon-sm"
            aria-label={
              view === "dia" ? "Dia anterior" : view === "mes" ? "Mês anterior" : "Período anterior"
            }
            onClick={() => step(-1)}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            onClick={() => setSearch({ date: undefined, from: undefined, to: undefined })}
            disabled={!search.date && !search.from && range.from <= today && today <= range.to}
          >
            Hoje
          </Button>
          <Button
            size="icon-sm"
            aria-label={
              view === "dia" ? "Próximo dia" : view === "mes" ? "Próximo mês" : "Próximo período"
            }
            onClick={() => step(1)}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
        <div className="agenda-range">
          <SoftText text={title} className="agenda-title" />
          <SoftText
            text={appts.data ? countLabel(counted, "agendamento", "agendamentos") : " "}
            className="muted num agenda-count"
          />
        </div>
        <SlidingTabs
          label="Visão"
          items={VIEW_TABS}
          value={view}
          onChange={(v) =>
            setSearch(
              v === "lista"
                ? { view: v }
                : { view: v, date: search.date ?? search.from, from: undefined, to: undefined },
            )
          }
          className="agenda-views"
        />
        <Button
          variant="primary"
          className="agenda-new"
          onClick={() => openNew(view === "dia" && date !== today ? { date } : {})}
          aria-label="Novo agendamento"
        >
          <Plus aria-hidden="true" />
          <span className="agenda-new-label">Novo agendamento</span>
        </Button>
      </header>

      <AgendaFilters
        search={search}
        onChange={setSearch}
        locations={locations.data ?? []}
        members={members.data ?? []}
      />

      {view === "dia" ? (
        <DayStrip
          from={fetchRange.from}
          date={date}
          today={today}
          counts={countByDay(all)}
          onPick={(d) => setSearch({ date: d })}
        />
      ) : null}

      <div className={cn("agenda-body", `agenda-body--${view}`)}>
        <Reveal ready={appts.isSuccess || appts.isError} skeleton={<AgendaSkeleton />}>
          {body}
        </Reveal>
        <footer className="agenda-foot muted">
          <span>
            {hoursLocations.length
              ? `Horário de funcionamento: ${hoursLocations
                  .map((l) => `${l.name}, ${hoursSummary(l)}`)
                  .join(" · ")}. Agendar fora dele pede confirmação.`
              : "Nenhuma unidade cadastrada ainda."}
            {session.isAdmin ? (
              <>
                {" "}
                <Link to="/configuracoes/agenda" className="link link--sm">
                  Editar horários
                </Link>
              </>
            ) : null}
          </span>
          <GoogleStatus link={google.data} now={now} />
        </footer>
      </div>

      <AppointmentDialog
        key={dialog.key}
        open={dialog.open}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        appointment={editing}
        draft={dialog.draft}
        onSaved={(a, created) => {
          setDialog((d) => ({ ...d, open: false }));
          toast(
            created
              ? `Agendamento criado: ${shortDay(dayKey(a.startsAt))} às ${formatTime(a.startsAt)}.`
              : "Agendamento salvo.",
          );
          const k = dayKey(a.startsAt);
          if (k < range.from || k > range.to)
            setSearch({
              date: k,
              from: undefined,
              to: undefined,
              view: view === "lista" ? "semana" : view,
            });
        }}
      />
    </div>
  );
}

function countByDay(items: Appointment[]): Map<DayKey, number> {
  const m = new Map<DayKey, number>();
  for (const a of items) {
    if (a.status === "cancelado") continue;
    const k = dayKey(a.startsAt);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** Faixa da semana na vista de dia: toca no dia para ir até ele. */
function DayStrip({
  from,
  date,
  today,
  counts,
  onPick,
}: {
  from: DayKey;
  date: DayKey;
  today: DayKey;
  counts: Map<DayKey, number>;
  onPick: (d: DayKey) => void;
}) {
  return (
    <nav className="astrip" aria-label="Dias da semana">
      {daysBetween(from, viewRange("semana", from).to).map((d) => {
        const n = counts.get(d) ?? 0;
        return (
          <button
            key={d}
            type="button"
            className={cn("astrip-day", d === date && "is-current", d === today && "is-today")}
            aria-current={d === date ? "date" : undefined}
            aria-label={`${shortDay(d)}: ${countLabel(n, "agendamento", "agendamentos")}`}
            onClick={() => onPick(d)}
          >
            <span className="label">{WEEKDAYS_SHORT[weekday(d)]}</span>
            <span className="astrip-num num">{Number(d.slice(8))}</span>
            <span className="astrip-count num" aria-hidden="true">
              {n ? n : ""}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

function GoogleStatus({
  link,
  now,
}: {
  link: ReturnType<typeof useGoogleLink>["data"];
  now: number;
}) {
  if (!link) return null;
  if (!link.connected)
    return (
      <span>
        Seu Google Calendar não está conectado.{" "}
        <Link to="/configuracoes/minha-conta" className="link link--sm">
          Conectar Google
        </Link>
      </span>
    );
  if (link.lastError)
    return (
      <span className="agenda-foot-err">
        Google Calendar com erro: {link.lastError}{" "}
        <Link to="/configuracoes/minha-conta" className="link link--sm">
          Ver conta
        </Link>
      </span>
    );
  return (
    <span>
      Seu Google Calendar ({link.calendarName ?? link.email}) sincronizado{" "}
      {link.lastSyncAt ? formatAgo(link.lastSyncAt, now) : "agora"}.
    </span>
  );
}

function AgendaSkeleton() {
  return (
    <div className="agenda-skel">
      {Array.from({ length: 6 }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: linhas estáticas do esqueleto
        <span key={i} className="sk" style={{ height: 56, width: `${90 - ((i * 13) % 30)}%` }} />
      ))}
    </div>
  );
}
