import { useCallback, useLayoutEffect, useRef } from "react";
import { cn } from "../../lib/utils.ts";

export interface TabItem<V extends string> {
  value: V;
  label: string;
  count?: number | null;
}

/**
 * Controle segmentado com a pílula deslizante (16-tabs-sliding): a pílula recebe
 * `translateX` e `width` da aba ativa; no primeiro quadro e no resize, sem transição.
 */
export function SlidingTabs<V extends string>({
  label,
  items,
  value,
  onChange,
  className,
  idBase,
}: {
  label: string;
  items: TabItem<V>[];
  value: V;
  onChange: (value: V) => void;
  className?: string;
  /** Com abas que mostram painéis: cada aba ganha `${idBase}-tab-<valor>` e aponta para `${idBase}-panel-<valor>`. */
  idBase?: string;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const firstRef = useRef(true);

  const moveTo = useCallback((animate: boolean) => {
    const bar = barRef.current;
    const pill = pillRef.current;
    if (!bar || !pill) return;
    const tab = bar.querySelector<HTMLElement>('.t-tab[aria-selected="true"]');
    if (!tab) {
      pill.style.width = "0px";
      return;
    }
    if (!animate) {
      const prev = pill.style.transition;
      pill.style.transition = "none";
      pill.style.transform = `translateX(${tab.offsetLeft}px)`;
      pill.style.width = `${tab.offsetWidth}px`;
      void pill.offsetWidth;
      pill.style.transition = prev;
    } else {
      pill.style.transform = `translateX(${tab.offsetLeft}px)`;
      pill.style.width = `${tab.offsetWidth}px`;
    }
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reposiciona quando a aba ativa ou os rótulos mudam
  useLayoutEffect(() => {
    moveTo(!firstRef.current);
    firstRef.current = false;
  }, [value, items, moveTo]);

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const ro = new ResizeObserver(() => moveTo(false));
    ro.observe(bar);
    return () => ro.disconnect();
  }, [moveTo]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const i = items.findIndex((it) => it.value === value);
    const next = items[(i + (e.key === "ArrowRight" ? 1 : items.length - 1)) % items.length];
    if (!next) return;
    onChange(next.value);
    requestAnimationFrame(() =>
      barRef.current?.querySelector<HTMLElement>('.t-tab[aria-selected="true"]')?.focus(),
    );
  };

  return (
    <div
      ref={barRef}
      className={cn("t-tabs", className)}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      <span ref={pillRef} className="t-tabs-pill" aria-hidden="true" />
      {items.map((it) => {
        const selected = it.value === value;
        return (
          <button
            key={it.value}
            type="button"
            role="tab"
            className="t-tab"
            id={idBase ? `${idBase}-tab-${it.value}` : undefined}
            aria-controls={idBase ? `${idBase}-panel-${it.value}` : undefined}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(it.value)}
          >
            {it.label}
            {it.count != null ? <span className="num"> {it.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
