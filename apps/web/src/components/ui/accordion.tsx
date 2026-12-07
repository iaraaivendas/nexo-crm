import { type ReactNode, useId, useState } from "react";
import { cn } from "../../lib/utils.ts";

/**
 * Seção recolhível (21-accordion): trilho grid 0fr ↔ 1fr e chevron que vira.
 * `bare` tira o cartão (para usar dentro de outro cartão) e `level` acerta o título.
 */
export function Accordion({
  title,
  meta,
  defaultOpen = false,
  children,
  className,
  bare = false,
  level = 2,
}: {
  title: ReactNode;
  meta?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
  bare?: boolean;
  level?: 2 | 3;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const Heading = level === 3 ? "h3" : "h2";
  return (
    <section className={cn(bare ? "t-acc t-acc--bare" : "card t-acc", className)} data-open={open}>
      <Heading style={{ margin: 0 }}>
        <button
          type="button"
          className="t-acc-head"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
        >
          <span
            className={cn("section-title", !bare && "section-title--lg")}
            style={{ flex: 1, minWidth: 0 }}
          >
            {title}
          </span>
          {meta ? <span className="t-acc-meta muted">{meta}</span> : null}
          <span className="t-acc-chevron" aria-hidden="true">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 6.5L8 10.5L12 6.5" />
            </svg>
          </span>
        </button>
      </Heading>
      {/* fechado, o conteúdo sai da ordem do Tab e do leitor de tela */}
      <div className="t-acc-panel" id={id} inert={!open}>
        <div className="t-acc-panel-inner">
          <div className="t-acc-body">{children}</div>
        </div>
      </div>
    </section>
  );
}
