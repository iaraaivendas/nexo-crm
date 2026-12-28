// Copiado do clone (feat/ui-pipefy, funil-page.tsx): seletor de funil e botão "Filtrar".
import { useRef, useState } from "react";
import { IconChevronDown, IconFilter } from "./icons.tsx";
import { inputClass, useDismiss } from "./parts.tsx";
import type { DealFilters, Member, Pipeline } from "./types.ts";

export function PipelineSwitcher({
  pipelines,
  currentId,
  onChange,
}: {
  pipelines: Pipeline[];
  currentId: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  const current = pipelines.find((p) => p.id === currentId);
  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-chip"
      >
        <h1 className="truncate text-base font-semibold leading-6 text-ink">{current?.name}</h1>
        <IconChevronDown size={16} className="shrink-0 text-ink-2" />
      </button>
      {open && (
        <ul
          aria-label="Funis"
          className="absolute top-9 left-0 z-30 w-72 rounded-lg border border-line bg-white p-1.5 shadow-[0_8px_24px_rgba(20,38,43,0.16)]"
        >
          {pipelines.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                aria-current={p.id === currentId ? "true" : undefined}
                onClick={() => {
                  onChange(p.id);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left text-sm hover:bg-paper ${p.id === currentId ? "font-semibold text-primary" : "text-ink"}`}
              >
                <span className="truncate">{p.name}</span>
                <span className="shrink-0 text-xs font-normal text-ink-2">
                  {p.stages.length} fases
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function FilterButton({
  filters,
  members,
  tags,
  onChange,
}: {
  filters: DealFilters;
  members: Member[];
  tags: string[];
  onChange: (f: Partial<DealFilters>) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  const active = (filters.assignedTo ? 1 : 0) + (filters.tag ? 1 : 0);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label="Filtrar cards"
        onClick={() => setOpen((v) => !v)}
        className={`flex h-8 items-center gap-1.5 rounded-full border px-2.5 sm:px-3 text-[13px] font-medium transition-colors ${active ? "border-primary/40 bg-[color-mix(in_srgb,var(--color-primary)_8%,white)] text-primary" : "border-line text-ink hover:bg-paper"}`}
      >
        <IconFilter size={16} />
        <span className="hidden sm:inline">Filtrar</span>
        {active > 0 && (
          <span className="rounded-full bg-primary px-1.5 text-[11px] leading-4 text-white">
            {active}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute top-10 right-0 z-30 w-72 rounded-lg border border-line bg-white p-4 shadow-[0_8px_24px_rgba(20,38,43,0.16)]">
          <div className="flex flex-col gap-4 text-[13px]">
            <label className="flex flex-col gap-1.5">
              <span className="font-medium">Responsável</span>
              <select
                className={inputClass}
                value={filters.assignedTo ?? ""}
                onChange={(e) => onChange({ assignedTo: e.currentTarget.value || null })}
              >
                <option value="">Todos</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-medium">Etiqueta</span>
              <select
                className={inputClass}
                value={filters.tag ?? ""}
                onChange={(e) => onChange({ tag: e.currentTarget.value || null })}
              >
                <option value="">Todas</option>
                {tags.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={!active}
              onClick={() => onChange({ assignedTo: null, tag: null })}
              className="self-start text-[13px] font-medium text-primary hover:underline disabled:text-ink-3 disabled:no-underline"
            >
              Limpar filtros
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
