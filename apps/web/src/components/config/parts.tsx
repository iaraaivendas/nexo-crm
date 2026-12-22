import type { ReactNode } from "react";
import { formatInt } from "../../lib/format.ts";
import { cn } from "../../lib/utils.ts";

/** Cartão de uma seção de Configurações: título em IBM Plex Sans, apoio e ações à direita. */
export function CfgCard({
  title,
  description,
  actions,
  children,
  className,
  labelledBy,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  labelledBy?: string;
}) {
  return (
    <section className={cn("card cfg-card", className)} aria-labelledby={labelledBy}>
      <header className="cfg-card-head">
        <div className="cfg-card-title">
          <h2 id={labelledBy} className="section-title section-title--lg">
            {title}
          </h2>
          {description ? <div className="cfg-card-desc muted">{description}</div> : null}
        </div>
        {actions ? <div className="cfg-card-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

/** Uso de um limite do plano: "4 de 10" com barra; `null` = sem limite. */
export function UsageMeter({
  label,
  used,
  limit,
}: {
  label: string;
  used: number;
  limit: number | null;
}) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  const full = limit !== null && used >= limit;
  return (
    <div className="meter-item">
      <div className="meter-row">
        <span>{label}</span>
        <span className="num muted">
          {limit === null
            ? `${formatInt(used)} · sem limite`
            : `${formatInt(used)} de ${formatInt(limit)}`}
        </span>
      </div>
      {/* o texto acima já diz o uso; a barra é só visual (sem limite, não há barra) */}
      {limit === null ? null : (
        <div className={cn("meter", full && "is-full")} aria-hidden="true">
          <i className="meter-fill" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
