import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarCheck2, CheckCircle2, Filter } from "lucide-react";
import { Avatar } from "../../components/avatar.tsx";
import { PageHeader } from "../../components/page-header.tsx";
import { AUTHOR_SERIES, GroupedBars, Legend } from "../../components/painel/grouped-bars.tsx";
import { HBarChart } from "../../components/painel/hbar-chart.tsx";
import { Delta, KpiTile, TileNote } from "../../components/painel/kpi-tile.tsx";
import { LineChart } from "../../components/painel/line-chart.tsx";
import {
  cleanSearch,
  comparisonLabel,
  type PainelSearch,
  periodPhrase,
  rangeOf,
  validatePainelSearch,
} from "../../components/painel/period.ts";
import { PeriodFilter } from "../../components/painel/period-filter.tsx";
import { Widget, WidgetFoot } from "../../components/painel/widget.tsx";
import { EmptyState, ErrorState } from "../../components/states.tsx";
import { Reveal } from "../../components/ui/reveal.tsx";
import {
  STATUS_CHIP,
  STATUS_LABEL,
  STATUS_LABEL_PLURAL,
  STATUS_ORDER,
} from "../../features/agenda/status.ts";
import { useDashboard } from "../../features/dashboard/api.ts";
import type { Dashboard } from "../../features/dashboard/types.ts";
import { useNow } from "../../hooks/use-now.ts";
import { type DayKey, dayLabel, rangeToApi } from "../../lib/dates.ts";
import {
  countLabel,
  dayKey,
  formatAgo,
  formatDuration,
  formatInt,
  formatLongDay,
  formatMoneyShort,
  formatPercent,
  formatTime,
  formatWaiting,
} from "../../lib/format.ts";

export const Route = createFileRoute("/_app/")({
  validateSearch: validatePainelSearch,
  component: PainelPage,
});

function PainelPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const range = rangeOf(search);
  const now = useNow();
  const dash = useDashboard({
    ...rangeToApi(range.from, range.to),
    pipelineId: search.pipelineId,
    locationId: search.locationId,
  });
  const setSearch = (next: PainelSearch) => navigate({ search: cleanSearch(next), replace: true });

  return (
    <>
      <PageHeader
        title="Painel"
        subtitle={`${formatLongDay(now)} · atualizado ${formatAgo(dash.dataUpdatedAt || now, now)}`}
      >
        <PeriodFilter search={search} onChange={setSearch} />
      </PageHeader>
      <div className="page-body">
        {dash.isError && !dash.data ? (
          <ErrorState error={dash.error} onRetry={() => dash.refetch()} />
        ) : (
          <Reveal ready={!!dash.data} skeleton={<PainelSkeleton />}>
            {dash.data ? (
              <PainelContent data={dash.data} range={range} search={search} now={now} />
            ) : null}
          </Reveal>
        )}
      </div>
    </>
  );
}

function PainelContent({
  data,
  range,
  search,
  now,
}: {
  data: Dashboard;
  range: { from: DayKey; to: DayKey };
  search: PainelSearch;
  now: number;
}) {
  const c = data.cards;
  const period = { from: range.from, to: range.to };
  const phrase = periodPhrase(range);
  const pipelineId = data.pipeline?.id;
  const locationId = search.locationId;
  const main = data.funnel.filter((s) => s.kind !== "lost");
  const lateral = data.funnel.filter((s) => s.kind === "lost");
  const first = main[0];
  const won = data.funnel.find((s) => s.kind === "won");
  const totals = data.messagesByAuthorWeekly.reduce(
    (acc, w) => ({ agent: acc.agent + w.agent, humans: acc.humans + w.humans }),
    { agent: 0, humans: 0 },
  );
  const allMessages = totals.agent + totals.humans;
  const today = dayKey(now);
  const upcoming = data.upcomingAppointments.slice(0, 6);

  return (
    <div className="painel">
      <section className="kpis" aria-label="Indicadores do período">
        <KpiTile
          label="Novos contatos"
          value={c.newContacts.value ?? 0}
          valueText={formatInt(c.newContacts.value)}
          link={{ to: "/contatos", search: period }}
        >
          <Delta metric={c.newContacts} />
          <TileNote text={comparisonLabel(range)} />
        </KpiTile>
        <KpiTile
          label="Conversas abertas"
          value={c.openConversations.value ?? 0}
          valueText={formatInt(c.openConversations.value)}
          link={{ to: "/caixa", search: {} }}
        >
          <TileNote
            text={countLabel(c.openConversations.unassigned, "não atribuída", "não atribuídas")}
          />
        </KpiTile>
        <KpiTile
          label="Aguardando humano"
          value={c.awaitingHuman.value ?? 0}
          valueText={formatInt(c.awaitingHuman.value)}
          link={{ to: "/caixa", search: { filter: "aguardando" } }}
          tone={c.awaitingHuman.value ? "warn" : undefined}
        >
          <TileNote text="mais de 15 min sem resposta" />
        </KpiTile>
        <KpiTile
          label="1ª resposta"
          value={c.firstResponseMedianSec.value ?? 0}
          valueText={formatDuration(c.firstResponseMedianSec.value)}
          link={{ to: "/relatorios", search }}
        >
          <Delta metric={c.firstResponseMedianSec} invert />
          <TileNote text="mediana, Ana ou equipe" />
        </KpiTile>
        <KpiTile
          label="Resposta humana"
          value={c.humanAfterHandoffMedianSec.value ?? 0}
          valueText={formatDuration(c.humanAfterHandoffMedianSec.value)}
          link={{ to: "/relatorios", search }}
        >
          <Delta metric={c.humanAfterHandoffMedianSec} invert />
          <TileNote
            text={`após ${countLabel(c.humanAfterHandoffMedianSec.handoffs, "passagem de bastão", "passagens de bastão")}`}
          />
        </KpiTile>
        <KpiTile
          label="Agendamentos"
          value={c.appointments.value ?? 0}
          valueText={formatInt(c.appointments.value)}
          link={{ to: "/agenda", search: { ...period, locationId } }}
        >
          <Delta metric={c.appointments} />
          <TileNote
            text={countLabel(
              c.appointments.confirmed,
              "confirmado ou realizado",
              "confirmados ou realizados",
            )}
          />
        </KpiTile>
        <KpiTile
          label="Comparecimento"
          value={Math.round((c.attendanceRate.value ?? 0) * 100)}
          valueText={formatPercent(c.attendanceRate.value)}
          link={{ to: "/agenda", search: { ...period, status: "nao_compareceu", locationId } }}
        >
          <Delta metric={c.attendanceRate} mode="points" />
          <TileNote
            text={countLabel(c.attendanceRate.noShow, "não compareceu", "não compareceram")}
          />
        </KpiTile>
        <KpiTile
          label="Vendas fechadas"
          value={c.wonValue.value ?? 0}
          valueText={formatMoneyShort(c.wonValue.value)}
          link={{ to: "/funil", search: { pipelineId, stageId: won?.stageId } }}
        >
          <Delta metric={c.wonValue} />
          <TileNote text={countLabel(c.wonValue.count, "venda", "vendas", "nenhuma venda")} />
        </KpiTile>
      </section>

      <section className="widgets">
        <Widget
          className="wg-7"
          title="Funil por etapa"
          subtitle={`Contatos que passaram por cada etapa ${phrase} · conversão sobre a etapa anterior`}
          link={{ to: "/funil", search: { pipelineId } }}
          linkLabel="Abrir funil"
        >
          {main.length ? (
            <HBarChart
              labelWidth={150}
              rows={main.map((s) => ({
                key: s.stageId,
                label: (
                  <>
                    {s.name}
                    {s.conversionFromPrevious !== null ? (
                      <span className="muted"> {formatPercent(s.conversionFromPrevious)}</span>
                    ) : null}
                  </>
                ),
                value: s.entered,
                link: { to: "/funil", search: { pipelineId, stageId: s.stageId } },
              }))}
            />
          ) : (
            <EmptyState icon={Filter} title="Este funil ainda não tem etapas" />
          )}
          <WidgetFoot>
            {first && won && first.entered ? (
              <span>
                Conversão {first.name.toLowerCase()} → {won.name.toLowerCase()}:{" "}
                <strong className="num">{formatPercent(won.entered / first.entered)}</strong>
              </span>
            ) : null}
            {lateral.map((s) => (
              <Link
                key={s.stageId}
                to="/funil"
                search={{ pipelineId, stageId: s.stageId }}
                className="link link--sm"
              >
                {s.name}: <span className="num">{formatInt(s.entered)}</span>
              </Link>
            ))}
          </WidgetFoot>
        </Widget>

        <Widget
          className="wg-5"
          title="Novos contatos por dia"
          subtitle={`${dayLabel(range.from)} – ${dayLabel(range.to)} · passe o mouse para ver o dia`}
          link={{ to: "/contatos", search: period }}
          linkLabel="Ver lista"
        >
          <LineChart points={data.leadsPerDay} label={`Novos contatos por dia ${phrase}`} />
        </Widget>

        <Widget
          className="wg-6"
          title="Conversas aguardando humano"
          subtitle="A Ana passou o bastão e ninguém respondeu ainda"
          link={{ to: "/caixa", search: { filter: "aguardando" } }}
          linkLabel="Abrir caixa"
          tone={data.awaitingHumanList.length ? "warn" : undefined}
        >
          {data.awaitingHumanList.length ? (
            <ul className="rows">
              {data.awaitingHumanList.slice(0, 6).map((a) => (
                <li key={a.conversationId}>
                  <Link
                    to="/caixa/$id"
                    params={{ id: a.conversationId }}
                    search={{ filter: "aguardando" }}
                    className="row"
                  >
                    <Avatar name={a.contact.name} size={32} tone="warn" />
                    <span className="row-main">
                      <span className="row-title">{a.contact.name}</span>
                      <span className="row-sub ellipsis">
                        {a.lastMessageText ? `“${a.lastMessageText}”` : "Mídia"}
                      </span>
                    </span>
                    <span className="row-wait num">{formatWaiting(a.waitingSince, now)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={CheckCircle2}
              title="Ninguém esperando"
              text="Todas as conversas passadas pela Ana já têm resposta."
            />
          )}
          {data.awaitingHumanList.length > 6 ? (
            <WidgetFoot>
              <Link to="/caixa" search={{ filter: "aguardando" }} className="link link--sm">
                Ver todas as {formatInt(data.awaitingHumanList.length)} na caixa
              </Link>
            </WidgetFoot>
          ) : null}
        </Widget>

        <Widget
          className="wg-6"
          title="Próximos agendamentos"
          subtitle="Hoje e amanhã"
          link={{ to: "/agenda", search: { locationId } }}
          linkLabel="Ver agenda"
        >
          {upcoming.length ? (
            <ul className="rows">
              {upcoming.map((a) => (
                <li key={a.id}>
                  <Link to="/contatos/$id" params={{ id: a.contact.id }} className="row">
                    <span className="row-time num">
                      {dayKey(a.startsAt) === today ? null : (
                        <span className="row-day">Amanhã</span>
                      )}
                      {formatTime(a.startsAt)}
                    </span>
                    <span className="row-main">
                      <span className="row-title">{a.contact.name}</span>
                      <span className="row-sub ellipsis">
                        {a.subject} · {a.location.name} · {a.professional.name}
                      </span>
                    </span>
                    <span className={STATUS_CHIP[a.status]}>{STATUS_LABEL[a.status]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={CalendarCheck2}
              title="Agenda livre"
              text="Nenhum agendamento para hoje ou amanhã."
            />
          )}
          {data.upcomingAppointments.length > upcoming.length ? (
            <WidgetFoot>
              <Link to="/agenda" search={{ locationId }} className="link link--sm">
                Ver mais {formatInt(data.upcomingAppointments.length - upcoming.length)} na agenda
              </Link>
            </WidgetFoot>
          ) : null}
        </Widget>

        <Widget
          className="wg-6"
          title="IA × equipe"
          subtitle="Mensagens enviadas por semana (a partir de segunda)"
          link={{ to: "/relatorios", search }}
          linkLabel="Detalhar"
        >
          <Legend series={AUTHOR_SERIES} />
          <GroupedBars
            label="Mensagens enviadas pela Ana e pela equipe, por semana"
            series={AUTHOR_SERIES}
            groups={data.messagesByAuthorWeekly.map((w) => ({
              key: w.week,
              label: dayLabel(w.week),
              values: { agent: w.agent, humans: w.humans },
            }))}
          />
          <WidgetFoot>
            <span>
              A Ana enviou{" "}
              <strong className="num">
                {allMessages ? formatPercent(totals.agent / allMessages) : "—"}
              </strong>{" "}
              das mensagens
            </span>
            <span>
              {countLabel(
                c.humanAfterHandoffMedianSec.handoffs,
                "passagem de bastão",
                "passagens de bastão",
              )}
            </span>
          </WidgetFoot>
        </Widget>

        <Widget
          className="wg-6"
          title="Agendamentos por estado"
          subtitle={`Agendamentos ${phrase}`}
          link={{ to: "/agenda", search: { ...period, locationId } }}
          linkLabel="Abrir agenda"
        >
          <HBarChart
            labelWidth={124}
            rows={STATUS_ORDER.map((st) => ({
              key: st,
              label: STATUS_LABEL_PLURAL[st],
              value: data.appointmentsByStatus.find((x) => x.status === st)?.count ?? 0,
              link: { to: "/agenda", search: { ...period, status: st, locationId } },
            }))}
          />
          {data.appointmentsByLocation.length > 1 ? (
            <WidgetFoot>
              {data.appointmentsByLocation.map((l) => (
                <Link
                  key={l.locationId}
                  to="/agenda"
                  search={{ ...period, locationId: l.locationId }}
                  className="link link--sm"
                >
                  {l.name} <span className="num">{formatInt(l.count)}</span>
                </Link>
              ))}
            </WidgetFoot>
          ) : null}
        </Widget>
      </section>
    </div>
  );
}

function PainelSkeleton() {
  return (
    <div className="painel">
      <div className="kpis">
        {Array.from({ length: 8 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: esqueleto estático
          <div key={i} className="card tile">
            <span className="sk" style={{ width: "50%", height: 11 }} />
            <span className="sk" style={{ width: "40%", height: 28 }} />
            <span className="sk" style={{ width: "70%", height: 11 }} />
          </div>
        ))}
      </div>
      <div className="widgets">
        <div className="card widget wg-7">
          <span className="sk" style={{ width: "40%", height: 16 }} />
          {Array.from({ length: 6 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: esqueleto estático
            <span key={i} className="sk" style={{ width: `${90 - i * 12}%`, height: 14 }} />
          ))}
        </div>
        <div className="card widget wg-5">
          <span className="sk" style={{ width: "50%", height: 16 }} />
          <span className="sk" style={{ width: "100%", height: 150 }} />
        </div>
      </div>
    </div>
  );
}
