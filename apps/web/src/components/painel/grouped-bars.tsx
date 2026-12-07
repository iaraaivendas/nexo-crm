import { formatInt } from "../../lib/format.ts";

/** Séries do gráfico IA × equipe (cores fixas do layout: Ana #0F8F7C, equipe #C26A0E). */
export const AUTHOR_SERIES: BarSeries[] = [
  { key: "agent", label: "Ana (IA)", color: "var(--ana)" },
  { key: "humans", label: "Equipe", color: "var(--team)" },
];

export interface BarSeries {
  key: string;
  label: string;
  color: string;
}

/** Barras agrupadas verticais (IA × equipe por semana). */
export function GroupedBars({
  groups,
  series,
  height = 150,
  label,
}: {
  groups: { key: string; label: string; values: Record<string, number> }[];
  series: BarSeries[];
  height?: number;
  label: string;
}) {
  const max = Math.max(1, ...groups.flatMap((g) => series.map((s) => g.values[s.key] ?? 0)));
  return (
    <figure className="gbars" aria-label={label} style={{ margin: 0 }}>
      <div
        className="gbars-plot"
        style={{ height, gridTemplateColumns: `repeat(${groups.length}, minmax(0, 1fr))` }}
      >
        {groups.map((g) => (
          <div key={g.key} className="gbars-group">
            {series.map((s) => {
              const v = g.values[s.key] ?? 0;
              return (
                <div key={s.key} className="gbars-col">
                  <span className="num gbars-v">{formatInt(v)}</span>
                  <span
                    className="gbars-bar"
                    style={{
                      height: `${Math.max(2, (v / max) * (height - 22))}px`,
                      background: s.color,
                    }}
                    title={`${s.label}: ${formatInt(v)}`}
                  />
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div
        className="gbars-x muted num"
        style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(0, 1fr))` }}
      >
        {groups.map((g) => (
          <span key={g.key}>{g.label}</span>
        ))}
      </div>
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th>Semana</th>
              {series.map((s) => (
                <th key={s.key}>{s.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.key}>
                <th scope="row">{g.label}</th>
                {series.map((s) => (
                  <td key={s.key}>{g.values[s.key] ?? 0}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

export function Legend({ series }: { series: BarSeries[] }) {
  return (
    <div className="legend">
      {series.map((s) => (
        <span key={s.key}>
          <i style={{ background: s.color }} aria-hidden="true" />
          {s.label}
        </span>
      ))}
    </div>
  );
}
