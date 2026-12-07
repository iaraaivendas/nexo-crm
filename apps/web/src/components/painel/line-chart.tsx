import { useId, useRef, useState } from "react";
import { useElementSize } from "../../hooks/use-element-size.ts";
import { dayLabel } from "../../lib/dates.ts";
import { formatInt } from "../../lib/format.ts";

/**
 * Linha com área (SVG próprio, sem biblioteca). O SVG usa o tamanho real do contêiner,
 * então o texto não encolhe; passe o mouse para ver o valor de cada dia.
 */
export function LineChart({
  points,
  minHeight = 170,
  color = "var(--ana)",
  label,
  unit = ["novo contato", "novos contatos"],
}: {
  points: { date: string; count: number }[];
  minHeight?: number;
  color?: string;
  label: string;
  unit?: [string, string];
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const size = useElementSize(wrapRef);
  const width = Math.max(240, Math.round(size.width || 560));
  const height = Math.max(minHeight, Math.round(size.height || minHeight));
  const pad = { l: 30, r: 12, t: 14, b: 24 };
  const [hover, setHover] = useState<number | null>(null);
  const gradId = useId();
  const max = Math.max(4, ...points.map((p) => p.count));
  const niceMax = Math.ceil(max / 4) * 4;
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const n = points.length;
  const x = (i: number) => pad.l + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const y = (v: number) => pad.t + innerH - (v / niceMax) * innerH;

  const pts = points.map((p, i) => [x(i), y(p.count)] as const);
  const line = pts
    .map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`)
    .join(" ");
  const base = pad.t + innerH;
  const area =
    pts.length > 1
      ? `${line} L${(pts.at(-1)?.[0] ?? 0).toFixed(1)},${base} L${(pts[0]?.[0] ?? 0).toFixed(1)},${base} Z`
      : "";

  const ticks = [0, niceMax / 4, niceMax / 2, (niceMax * 3) / 4, niceMax];
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(innerW / 64))));
  const active = hover !== null ? points[hover] : undefined;
  const slot = innerW / Math.max(1, n - 1);

  return (
    <div ref={wrapRef} className="chart" style={{ minHeight }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        height={height}
        role="img"
        aria-label={label}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.22" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <g stroke="var(--line)" strokeWidth="1">
          {ticks.map((t) => (
            <line key={t} x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} />
          ))}
        </g>
        <g className="num" fill="var(--muted-ink)" fontSize="11" textAnchor="end">
          {ticks.map((t) => (
            <text key={t} x={pad.l - 6} y={y(t) + 4}>
              {formatInt(t)}
            </text>
          ))}
        </g>
        {area ? <path d={area} fill={`url(#${gradId})`} /> : null}
        {n > 1 ? (
          <path
            d={line}
            fill="none"
            stroke={color}
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ) : null}
        {n === 1 && points[0] ? (
          <circle cx={x(0)} cy={y(points[0].count)} r="4.5" fill={color} />
        ) : null}
        <g fill="var(--muted-ink)" fontSize="11" textAnchor="middle">
          {points.map((p, i) =>
            (n - 1 - i) % labelEvery === 0 ? (
              <text
                key={p.date}
                x={x(i)}
                y={height - 6}
                textAnchor={i === 0 && n > 1 ? "start" : i === n - 1 && n > 1 ? "end" : "middle"}
              >
                {dayLabel(p.date)}
              </text>
            ) : null,
          )}
        </g>
        {active && hover !== null ? (
          <g>
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={pad.t}
              y2={base}
              stroke="var(--ink)"
              strokeDasharray="3 3"
            />
            <circle
              cx={x(hover)}
              cy={y(active.count)}
              r="4.5"
              fill={color}
              stroke="#fff"
              strokeWidth="2"
            />
          </g>
        ) : null}
        {points.map((p, i) => (
          <rect
            key={p.date}
            x={n <= 1 ? pad.l : x(i) - slot / 2}
            y={pad.t}
            width={n <= 1 ? innerW : slot}
            height={innerH}
            fill="transparent"
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover(null)}
          />
        ))}
      </svg>
      {active && hover !== null ? (
        <div
          className="chart-tip"
          style={{
            left: Math.min(width - 70, Math.max(70, x(hover))),
            top: y(active.count),
          }}
          role="status"
        >
          <span className="chart-tip-day">{dayLabel(active.date)}</span>
          <span className="num">
            {formatInt(active.count)} {active.count === 1 ? unit[0] : unit[1]}
          </span>
        </div>
      ) : null}
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <tbody>
            {points.map((p) => (
              <tr key={p.date}>
                <th scope="row">{dayLabel(p.date)}</th>
                <td>{p.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
