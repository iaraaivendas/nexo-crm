import type { LinkProps } from "@tanstack/react-router";
import type { Dashboard } from "../../features/dashboard/types.ts";
import type { DayKey } from "../../lib/dates.ts";
import {
  countLabel,
  formatDuration,
  formatInt,
  formatMoneyShort,
  formatPercent,
} from "../../lib/format.ts";
import { Delta, KpiTile, TileNote } from "./kpi-tile.tsx";
import { comparisonLabel, type PainelSearch } from "./period.ts";

/**
 * Os oito cartões do período (Painel e Relatórios). Cada número leva à lista
 * correspondente; os dois tempos de resposta não têm lista e vão para `timeLink`.
 */
export function KpiGrid({
  data,
  range,
  search,
  timeLink,
}: {
  data: Dashboard;
  range: { from: DayKey; to: DayKey };
  search: PainelSearch;
  timeLink: LinkProps;
}) {
  const c = data.cards;
  const period = { from: range.from, to: range.to };
  const pipelineId = data.pipeline?.id;
  const locationId = search.locationId;
  const won = data.funnel.find((s) => s.kind === "won");
  return (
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
        link={timeLink}
      >
        <Delta metric={c.firstResponseMedianSec} invert />
        <TileNote text="mediana, Ana ou equipe" />
      </KpiTile>
      <KpiTile
        label="Resposta humana"
        value={c.humanAfterHandoffMedianSec.value ?? 0}
        valueText={formatDuration(c.humanAfterHandoffMedianSec.value)}
        link={timeLink}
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
  );
}
