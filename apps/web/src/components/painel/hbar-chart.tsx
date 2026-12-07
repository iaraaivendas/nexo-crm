import { Link, type LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { formatInt } from "../../lib/format.ts";

export interface HBarRow {
  key: string;
  label: ReactNode;
  value: number;
  /** texto à direita; padrão = valor */
  valueText?: string;
  color?: string;
  link?: LinkProps;
}

/** Barras horizontais (SVG não é preciso: são `div`s com largura proporcional). */
export function HBarChart({
  rows,
  max,
  labelWidth = 118,
  big = false,
}: {
  rows: HBarRow[];
  max?: number;
  labelWidth?: number;
  big?: boolean;
}) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul
      className={big ? "hbars hbars--big" : "hbars"}
      style={{ "--hbar-label": `${labelWidth}px` } as React.CSSProperties}
    >
      {rows.map((r) => {
        const pct = top ? Math.max(0, Math.min(100, (r.value / top) * 100)) : 0;
        const content = (
          <>
            <span className="hbar-label">{r.label}</span>
            <span className="hbar-track" aria-hidden="true">
              <span
                className="hbar-fill"
                style={{ width: `${pct}%`, background: r.color ?? "var(--ana)" }}
              />
            </span>
            <span className="hbar-n num">{r.valueText ?? formatInt(r.value)}</span>
          </>
        );
        return (
          <li key={r.key}>
            {r.link ? (
              <Link {...r.link} className="hbar hbar--link">
                {content}
              </Link>
            ) : (
              <div className="hbar">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
