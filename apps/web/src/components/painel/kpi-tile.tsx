import { Link, type LinkProps } from "@tanstack/react-router";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import type { Metric } from "../../features/dashboard/types.ts";
import { cn } from "../../lib/utils.ts";
import { SoftText, SubtleNumber } from "../ui/motion-text.tsx";

/** Variação contra o período anterior: seta + percentual (ou pontos, para taxas). */
export function Delta({
  metric,
  mode = "percent",
  invert = false,
}: {
  metric: Metric;
  mode?: "percent" | "points";
  invert?: boolean;
}) {
  if (metric.value === null || metric.previous === null) return null;
  const diff = mode === "points" ? (metric.value - metric.previous) * 100 : (metric.delta ?? null);
  if (diff === null || !Number.isFinite(diff)) return null;
  const rounded = mode === "points" ? Math.round(diff) : Math.round(diff * 100);
  if (rounded === 0) return <span className="delta">=</span>;
  const up = rounded > 0;
  const good = invert ? !up : up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  const text = mode === "points" ? `${Math.abs(rounded)} pts` : `${Math.abs(rounded)}%`;
  return (
    <span className={cn("delta", good ? "up" : "down")}>
      <Icon aria-hidden="true" />
      <span className="sr-only">{up ? "subiu" : "caiu"} </span>
      {text}
    </span>
  );
}

/** Cartão de indicador: rótulo, número grande (muda em silêncio) e linha de apoio. Tudo é link. */
export function KpiTile({
  label,
  value,
  valueText,
  link,
  children,
  tone,
}: {
  label: string;
  value: number;
  valueText: string;
  link: LinkProps;
  children?: ReactNode;
  tone?: "warn";
}) {
  return (
    <Link {...link} className={cn("card card--link tile", tone === "warn" && "card--warn")}>
      <span className="label">{label}</span>
      <SubtleNumber
        value={value}
        text={valueText}
        className={cn("v serif num", tone === "warn" && "tile-warn")}
      />
      <span className="d">{children}</span>
    </Link>
  );
}

export function TileNote({ text }: { text: string }) {
  return <SoftText text={text} />;
}
