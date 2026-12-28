import { Link, type LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils.ts";
import { SoftText } from "../ui/motion-text.tsx";

/** Bloco do painel: título em IBM Plex Sans, linha de apoio e um link "Abrir …" à direita. */
export function Widget({
  title,
  subtitle,
  link,
  linkLabel,
  tone,
  className,
  children,
}: {
  title: string;
  subtitle?: string;
  link?: LinkProps;
  linkLabel?: string;
  tone?: "warn";
  className?: string;
  children: ReactNode;
}) {
  return (
    <article
      className={cn("card widget", tone === "warn" && "card--warn", className)}
      aria-label={title}
    >
      <header className="widget-head">
        <div className="widget-title">
          <h2 className="serif">{title}</h2>
          {subtitle ? <SoftText text={subtitle} className="widget-sub" /> : null}
        </div>
        {link && linkLabel ? (
          <Link {...link} className="link link--sm widget-link">
            {linkLabel}
          </Link>
        ) : null}
      </header>
      {children}
    </article>
  );
}

/** Rodapé discreto do widget, com itens separados. */
export function WidgetFoot({ children }: { children: ReactNode }) {
  return <div className="widget-foot">{children}</div>;
}
