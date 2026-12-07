import { createFileRoute, Link } from "@tanstack/react-router";
import { Filter } from "lucide-react";
import { useId, useState } from "react";
import { PageHeader } from "../../components/page-header.tsx";
import { FunnelTable } from "../../components/painel/funnel-table.tsx";
import { AUTHOR_SERIES, GroupedBars, Legend } from "../../components/painel/grouped-bars.tsx";
import { HBarChart } from "../../components/painel/hbar-chart.tsx";
import { KpiGrid } from "../../components/painel/kpi-grid.tsx";
import { LineChart } from "../../components/painel/line-chart.tsx";
import {
  cleanSearch,
  type PainelSearch,
  periodPhrase,
  rangeOf,
  validatePainelSearch,
} from "../../components/painel/period.ts";
import { PeriodFilter } from "../../components/painel/period-filter.tsx";
import { Widget, WidgetFoot } from "../../components/painel/widget.tsx";
import { EmptyState, ErrorState } from "../../components/states.tsx";
import { Reveal } from "../../components/ui/reveal.tsx";
import { STATUS_COLOR, STATUS_LABEL_PLURAL, STATUS_ORDER } from "../../features/agenda/status.ts";
import { useDashboard } from "../../features/dashboard/api.ts";
import type { Dashboard } from "../../features/dashboard/types.ts";
import { useNow } from "../../hooks/use-now.ts";
import { type DayKey, dayLabel, rangeToApi } from "../../lib/dates.ts";
import {
  countLabel,
  formatAgo,
  formatDuration,
  formatInt,
  formatPercent,
} from "../../lib/format.ts";

export const Route = createFileRoute("/_app/relatorios")({
  validateSearch: validatePainelSearch,
  component: RelatoriosPage,
});

function RelatoriosPage() {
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
        title="Relatórios"
        subtitle={`${dayLabel(range.from)} – ${dayLabel(range.to)} · atualizado ${formatAgo(
          dash.dataUpdatedAt || now,
          now,
        )}`}
      >
        <PeriodFilter search={search} onChange={setSearch} />
      </PageHeader>
      <div className="page-body">
        {dash.isError && !dash.data ? (
          <ErrorState error={dash.error} onRetry={() => dash.refetch()} />
        ) : (
          <Reveal ready={!!dash.data} skeleton={<RelatoriosSkeleton />}>
            {dash.data ? (
              <RelatoriosContent data={dash.data} range={range} search={search} />
            ) : null}
          </Reveal>
        )}
      </div>
    </>
  );
}

function RelatoriosContent({
  data,
  range,
  search,
}: {
  data: Dashboard;
  range: { from: DayKey; to: DayKey };
  search: PainelSearch;
}) {
  const period = { from: range.from, to: range.to };
  const phrase = periodPhrase(range);
  const pipelineId = data.pipeline?.id;
  const locationId = search.locationId;
  const main = data.funnel.filter((s) => s.kind !== "lost");
  const first = main[0];
  const won = data.funnel.find((s) => s.kind === "won");
  const slowest = main
    .filter((s) => s.avgTimeInStageSec !== null && s.kind === "open")
    .sort((a, b) => (b.avgTimeInStageSec ?? 0) - (a.avgTimeInStageSec ?? 0))[0];
  const leads = data.leadsPerDay.reduce((acc, d) => acc + d.count, 0);
  const peak = data.leadsPerDay.reduce<{ date: string; count: number } | null>(
    (acc, d) => (!acc || d.count > acc.count ? d : acc),
    null,
  );
  const totals = data.messagesByAuthorWeekly.reduce(
    (acc, w) => ({ agent: acc.agent + w.agent, humans: acc.humans + w.humans }),
    { agent: 0, humans: 0 },
  );
  const allMessages = totals.agent + totals.humans;
  const c = data.cards;

  return (
    <div className="painel relatorios">
      <section className="rsection" aria-labelledby="rel-atendimento">
        <div className="rsection-head">
          <h2 id="rel-atendimento" className="section-title">
            Atendimento
          </h2>
          <span className="muted">cada número abre a lista correspondente</span>
        </div>
        <KpiGrid
          data={data}
          range={range}
          search={search}
          timeLink={{ to: "/caixa", search: {} }}
        />
      </section>

      <Widget
        title={data.pipeline ? `Funil · ${data.pipeline.name}` : "Funil"}
        subtitle={`Entradas e saídas ${phrase}, cards em cada etapa agora e tempo médio na etapa`}
        link={{ to: "/funil", search: { pipelineId } }}
        linkLabel="Abrir funil"
      >
        {data.funnel.length ? (
          <FunnelTable stages={data.funnel} pipelineId={pipelineId} />
        ) : (
          <EmptyState icon={Filter} title="Este funil ainda não tem etapas" />
        )}
        <WidgetFoot>
          {first && won && first.entered ? (
            <span>
              {first.name} → {won.name}:{" "}
              <strong className="num">{formatPercent(won.entered / first.entered)}</strong>
            </span>
          ) : null}
          {slowest ? (
            <span>
              Etapa mais demorada: {slowest.name},{" "}
              <strong className="num">{formatDuration(slowest.avgTimeInStageSec)}</strong> em média
            </span>
          ) : null}
        </WidgetFoot>
      </Widget>

      <section className="widgets">
        <Widget
          className="wg-6"
          title="Novos contatos por dia"
          subtitle={`${dayLabel(range.from)} – ${dayLabel(range.to)} · passe o mouse para ver o dia`}
          link={{ to: "/contatos", search: period }}
          linkLabel="Ver lista"
        >
          <LineChart
            points={data.leadsPerDay}
            minHeight={260}
            label={`Novos contatos por dia ${phrase}`}
          />
          <WidgetFoot>
            <span>
              Total: <strong className="num">{formatInt(leads)}</strong>
            </span>
            {data.leadsPerDay.length ? (
              <span>
                Média por dia:{" "}
                <strong className="num">
                  {(leads / data.leadsPerDay.length).toLocaleString("pt-BR", {
                    maximumFractionDigits: 1,
                  })}
                </strong>
              </span>
            ) : null}
            {peak?.count ? (
              <span>
                Dia com mais: {dayLabel(peak.date)} (<span className="num">{peak.count}</span>)
              </span>
            ) : null}
          </WidgetFoot>
        </Widget>

        <Widget
          className="wg-6"
          title="Mensagens enviadas"
          subtitle="Por semana (a partir de segunda), Ana e equipe"
          link={{ to: "/caixa", search: {} }}
          linkLabel="Abrir caixa"
        >
          <Legend series={AUTHOR_SERIES} />
          <GroupedBars
            label="Mensagens enviadas pela Ana e pela equipe, por semana"
            series={AUTHOR_SERIES}
            height={236}
            groups={data.messagesByAuthorWeekly.map((w) => ({
              key: w.week,
              label: dayLabel(w.week),
              values: { agent: w.agent, humans: w.humans },
            }))}
          />
          <WidgetFoot>
            <span>
              Ana <strong className="num">{formatInt(totals.agent)}</strong> · equipe{" "}
              <strong className="num">{formatInt(totals.humans)}</strong>
            </span>
            <span>
              A Ana enviou{" "}
              <strong className="num">
                {allMessages ? formatPercent(totals.agent / allMessages) : "—"}
              </strong>
            </span>
            <MessagesTable weeks={data.messagesByAuthorWeekly} />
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
            big
            labelWidth={140}
            rows={STATUS_ORDER.map((st) => ({
              key: st,
              label: STATUS_LABEL_PLURAL[st],
              value: data.appointmentsByStatus.find((x) => x.status === st)?.count ?? 0,
              color: STATUS_COLOR[st],
              link: { to: "/agenda", search: { ...period, status: st, locationId } },
            }))}
          />
          <WidgetFoot>
            <span>
              Comparecimento:{" "}
              <strong className="num">{formatPercent(c.attendanceRate.value)}</strong>
            </span>
            <span>{countLabel(c.attendanceRate.noShow, "não compareceu", "não compareceram")}</span>
          </WidgetFoot>
        </Widget>

        <Widget
          className="wg-6"
          title="Agendamentos por unidade"
          subtitle={`Agendamentos ${phrase}, todas as situações`}
          link={{ to: "/agenda", search: period }}
          linkLabel="Abrir agenda"
        >
          {data.appointmentsByLocation.length ? (
            <HBarChart
              big
              labelWidth={140}
              rows={data.appointmentsByLocation.map((l) => ({
                key: l.locationId,
                label: l.name,
                value: l.count,
                color: "var(--accent)",
                link: { to: "/agenda", search: { ...period, locationId: l.locationId } },
              }))}
            />
          ) : (
            <EmptyState title="Nenhum agendamento no período" />
          )}
          {locationId ? (
            <WidgetFoot>
              <Link
                to="/relatorios"
                search={{ ...search, locationId: undefined }}
                className="link link--sm"
              >
                Ver todas as unidades
              </Link>
            </WidgetFoot>
          ) : null}
        </Widget>
      </section>
    </div>
  );
}

/** "Ver como tabela": os mesmos números do gráfico, para ler ou copiar. */
function MessagesTable({ weeks }: { weeks: Dashboard["messagesByAuthorWeekly"] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="link link--sm rtable-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "Esconder tabela" : "Ver como tabela"}
      </button>
      <div id={id} className="rtable-wrap rtable-msgs" hidden={!open}>
        <table className="rtable">
          <caption className="sr-only">Mensagens enviadas por semana</caption>
          <thead>
            <tr>
              <th scope="col">Semana de</th>
              <th scope="col">Ana</th>
              <th scope="col">Equipe</th>
              <th scope="col">Ana (%)</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w.week}>
                <th scope="row">{dayLabel(w.week)}</th>
                <td className="num">{formatInt(w.agent)}</td>
                <td className="num">{formatInt(w.humans)}</td>
                <td className="num">
                  {w.agent + w.humans ? formatPercent(w.agent / (w.agent + w.humans)) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function RelatoriosSkeleton() {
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
      <div className="card widget">
        <span className="sk" style={{ width: "30%", height: 16 }} />
        {Array.from({ length: 7 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: esqueleto estático
          <span key={i} className="sk" style={{ width: "100%", height: 18 }} />
        ))}
      </div>
    </div>
  );
}
