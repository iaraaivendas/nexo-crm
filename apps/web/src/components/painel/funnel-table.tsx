import { Link } from "@tanstack/react-router";
import type { FunnelStage } from "../../features/dashboard/types.ts";
import { formatDuration, formatInt, formatPercent } from "../../lib/format.ts";

/** Tabela do funil em Relatórios: entradas, conversão, saídas, cards agora e tempo médio por etapa. */
export function FunnelTable({
  stages,
  pipelineId,
}: {
  stages: FunnelStage[];
  pipelineId: string | undefined;
}) {
  const main = stages.filter((s) => s.kind !== "lost");
  const lateral = stages.filter((s) => s.kind === "lost");
  const top = Math.max(1, ...stages.map((s) => s.entered));
  const row = (s: FunnelStage) => (
    <tr key={s.stageId}>
      <th scope="row">
        <Link to="/funil" search={{ pipelineId, stageId: s.stageId }} className="rtable-stage">
          <span className="menu-dot" style={{ background: s.color }} aria-hidden="true" />
          <span className="ellipsis">{s.name}</span>
        </Link>
      </th>
      <td className="rtable-bar-cell">
        <span className="rtable-bar">
          <span className="rtable-track" aria-hidden="true">
            <span
              className="rtable-fill"
              style={{ width: `${(s.entered / top) * 100}%`, background: s.color }}
            />
          </span>
          <span className="num rtable-strong">{formatInt(s.entered)}</span>
        </span>
      </td>
      <td className="num">
        {s.conversionFromPrevious === null ? "—" : formatPercent(s.conversionFromPrevious)}
      </td>
      <td className="num">{formatInt(s.exited)}</td>
      <td className="num">{formatInt(s.now)}</td>
      <td className="num">{formatDuration(s.avgTimeInStageSec)}</td>
    </tr>
  );
  return (
    <div className="rtable-wrap">
      <table className="rtable">
        <caption className="sr-only">
          Funil por etapa: entradas e saídas no período, conversão sobre a etapa anterior, cards na
          etapa agora e tempo médio na etapa
        </caption>
        <thead>
          <tr>
            <th scope="col">Etapa</th>
            <th scope="col">Entradas</th>
            <th scope="col">Conversão</th>
            <th scope="col">Saídas</th>
            <th scope="col">Agora</th>
            <th scope="col">Tempo médio</th>
          </tr>
        </thead>
        <tbody>{main.map(row)}</tbody>
        {lateral.length ? (
          <tbody className="rtable-lateral">
            <tr>
              <th scope="rowgroup" colSpan={6} className="label">
                Fora do fluxo
              </th>
            </tr>
            {lateral.map(row)}
          </tbody>
        ) : null}
      </table>
    </div>
  );
}
