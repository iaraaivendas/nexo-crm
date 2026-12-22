import type { ReactNode } from "react";
import { cn } from "../lib/utils.ts";

/** Cabeçalho de página: título em IBM Plex Sans, linha de apoio e ações à direita. */
export function PageHeader({
  title,
  subtitle,
  actions,
  className,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <header className={cn("page-header", className)}>
      <div className="page-header-title">
        <h1 className="page-title">{title}</h1>
        {subtitle ? <div className="page-subtitle">{subtitle}</div> : null}
      </div>
      {children}
      {actions ? <div className="page-header-actions">{actions}</div> : null}
    </header>
  );
}
