import { type ReactNode, useId, useState } from "react";
import { cn } from "../../lib/utils.ts";

/** Seção recolhível (21-accordion): trilho grid 0fr ↔ 1fr e chevron que vira. */
export function Accordion({
  title,
  meta,
  defaultOpen = false,
  children,
  className,
}: {
  title: ReactNode;
  meta?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className={cn("card t-acc", className)} data-open={open}>
      <h2 style={{ margin: 0 }}>
        <button
          type="button"
          className="t-acc-head"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
        >
          <span className="section-title section-title--lg" style={{ flex: 1, minWidth: 0 }}>
            {title}
          </span>
          {meta ? (
            <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
              {meta}
            </span>
          ) : null}
          <span className="t-acc-chevron" aria-hidden="true">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 6.5L8 10.5L12 6.5" />
            </svg>
          </span>
        </button>
      </h2>
      <div className="t-acc-panel" id={id}>
        <div className="t-acc-panel-inner">
          <div style={{ padding: "0 16px 16px" }}>{children}</div>
        </div>
      </div>
    </section>
  );
}
