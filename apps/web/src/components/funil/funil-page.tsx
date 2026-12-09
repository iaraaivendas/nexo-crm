import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  IconChevronDown,
  IconFilter,
  IconInfo,
  IconKanban,
  IconList,
  IconPlus,
  IconSearch,
  IconSparkles,
} from "../icons.tsx";
import { Board } from "./board.tsx";
import { CreateDealForm } from "./create-deal-form.tsx";
import { DealModal } from "./deal-modal.tsx";
import { filterDeals, funilReducer, newDealId } from "./funil-state.ts";
import { ListView } from "./list-view.tsx";
import { CURRENT_USER_ID, INITIAL_DEALS, MEMBERS, PIPELINES, UNIDADES } from "./mock-data.ts";
import { inputClass, useDismiss } from "./parts.tsx";
import type { DealFilters, FunilView } from "./types.ts";

const AUTHOR = `user:${CURRENT_USER_ID}`;

function readUrl() {
  const p = new URLSearchParams(location.search);
  return {
    view: (p.get("view") === "lista" ? "lista" : "kanban") as FunilView,
    card: p.get("card"),
    pipeline: p.get("pipeline"),
  };
}

function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function PipelineSwitcher({
  currentId,
  onChange,
}: {
  currentId: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  const current = PIPELINES.find((p) => p.id === currentId);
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
          {PIPELINES.map((p) => (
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

function FilterButton({
  filters,
  tags,
  onChange,
}: {
  filters: DealFilters;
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
                {MEMBERS.map((m) => (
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

export function FunilPage() {
  const initial = useMemo(readUrl, []);
  const [deals, dispatch] = useReducer(funilReducer, INITIAL_DEALS);
  const [pipelineId, setPipelineId] = useState(
    PIPELINES.some((p) => p.id === initial.pipeline)
      ? (initial.pipeline as string)
      : (PIPELINES.find((p) => p.isDefault)?.id ?? "p_ana"),
  );
  const [view, setView] = useState<FunilView>(initial.view);
  const [openId, setOpenId] = useState<string | null>(initial.card);
  const [creatingIn, setCreatingIn] = useState<string | null>(null);
  const [filters, setFilters] = useState<DealFilters>({ query: "", assignedTo: null, tag: null });
  const now = useNow();

  const pipeline =
    PIPELINES.find((p) => p.id === pipelineId) ?? (PIPELINES[0] as (typeof PIPELINES)[number]);
  const visible = useMemo(() => filterDeals(deals, pipeline, filters), [deals, pipeline, filters]);
  const tags = useMemo(() => [...new Set(deals.flatMap((d) => d.tags))].sort(), [deals]);
  const openDeal = deals.find((d) => d.id === openId) ?? null;

  useEffect(() => {
    const p = new URLSearchParams();
    if (view === "lista") p.set("view", "lista");
    if (!PIPELINES.find((x) => x.id === pipelineId)?.isDefault) p.set("pipeline", pipelineId);
    if (openId) p.set("card", openId);
    const qs = p.toString();
    history.replaceState(null, "", `${location.pathname}${qs ? `?${qs}` : ""}`);
  }, [view, pipelineId, openId]);

  const move = (dealId: string, stageId: string) =>
    dispatch({ type: "move", dealId, stageId, author: AUTHOR, at: new Date().toISOString() });
  const initialStageId =
    pipeline.stages.find((s) => s.isInitial)?.id ?? pipeline.stages[0]?.id ?? "";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Cabeçalho do pipe: tile + nome (seletor) + info; pílulas */}
      <div className="shrink-0 px-6 pt-4">
        <div className="flex items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded bg-[color-mix(in_srgb,var(--color-primary)_12%,white)] text-primary">
            <IconKanban size={18} />
          </span>
          <PipelineSwitcher
            currentId={pipelineId}
            onChange={(id) => {
              setPipelineId(id);
              setOpenId(null);
            }}
          />
          <span
            className="shrink-0 text-ink-2"
            title="Arraste os cards entre as fases ou abra um card para movê-lo"
          >
            <IconInfo size={18} />
          </span>
        </div>
        <div className="mt-3 flex items-center gap-1 overflow-x-auto">
          <span className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-line-2 px-3 text-[13px] font-medium text-ink">
            <IconKanban size={16} />
            Funil
          </span>
          {pipeline.agentName && (
            <span
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ana"
              title="Agente de IA ligado a este funil pela API"
            >
              <IconSparkles size={16} />
              {pipeline.agentName} move os cards
              <span className="size-1.5 rounded-full bg-ana" />
            </span>
          )}
        </div>
      </div>

      {/* Abas de visão + busca e filtro */}
      <div className="mx-6 mt-2 flex shrink-0 items-center gap-3 border-b border-line-2">
        <div role="tablist" aria-label="Visões do funil" className="flex">
          {(
            [
              ["kanban", "Kanban", <IconKanban key="k" size={16} />],
              ["lista", "Lista", <IconList key="l" size={16} />],
            ] as const
          ).map(([key, label, icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => setView(key)}
              className={`relative flex h-12 items-center gap-1.5 px-4 text-[13px] font-medium transition-colors ${view === key ? "text-ink after:absolute after:inset-x-2 after:bottom-[-1px] after:h-0.5 after:rounded-full after:bg-primary" : "text-ink-2 hover:text-ink"}`}
            >
              <span className={view === key ? "text-primary" : ""}>{icon}</span>
              {label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <label className="relative flex items-center">
            <span className="sr-only">Procurar cards</span>
            <IconSearch size={16} className="pointer-events-none absolute left-3 text-ink-2" />
            <input
              type="search"
              placeholder="Procurar cards"
              value={filters.query}
              onChange={(e) => {
                const query = e.currentTarget.value;
                setFilters((f) => ({ ...f, query }));
              }}
              className="h-8 w-36 rounded-full border border-line bg-white pr-3 pl-9 text-[13px] outline-none placeholder:text-ink-3 focus:border-primary focus:ring-2 focus:ring-primary/15 sm:w-56"
            />
          </label>
          <FilterButton
            filters={filters}
            tags={tags}
            onChange={(f) => setFilters((prev) => ({ ...prev, ...f }))}
          />
        </div>
      </div>

      {view === "kanban" ? (
        <Board
          pipeline={pipeline}
          deals={visible}
          members={MEMBERS}
          now={now}
          onOpen={setOpenId}
          onCreate={setCreatingIn}
          onMove={move}
        />
      ) : (
        <ListView
          pipeline={pipeline}
          deals={visible}
          members={MEMBERS}
          now={now}
          onOpen={setOpenId}
        />
      )}

      {!openDeal && !creatingIn && (
        <button
          type="button"
          onClick={() => setCreatingIn(initialStageId)}
          className="fixed bottom-6 left-6 z-30 flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-[13px] font-medium text-white shadow-[0_6px_16px_rgba(14,110,99,0.32)] transition-colors hover:bg-primary-hover md:left-8"
        >
          <IconPlus size={18} />
          Criar novo card
        </button>
      )}

      {openDeal && (
        <DealModal
          deal={openDeal}
          pipeline={PIPELINES.find((p) => p.id === openDeal.pipelineId) ?? pipeline}
          members={MEMBERS}
          unidades={UNIDADES}
          onClose={() => setOpenId(null)}
          onMove={(stageId) => move(openDeal.id, stageId)}
          onUpdate={(patch, text) =>
            dispatch({
              type: "update",
              dealId: openDeal.id,
              patch,
              text,
              author: AUTHOR,
              at: new Date().toISOString(),
            })
          }
        />
      )}

      {creatingIn && (
        <CreateDealForm
          pipeline={pipeline}
          members={MEMBERS}
          initialStageId={creatingIn}
          onCancel={() => setCreatingIn(null)}
          onCreate={(data) => {
            const at = new Date().toISOString();
            const id = newDealId();
            dispatch({
              type: "create",
              deal: {
                id,
                pipelineId: pipeline.id,
                stageId: data.stageId,
                title: data.title,
                contactName: data.contactName,
                phone: data.phone,
                value: data.value,
                assignedTo: data.assignedTo,
                tags: [],
                fields: {
                  procedimento: data.procedimento || undefined,
                  observacoes: data.observacoes || undefined,
                },
                origin: "manual",
                aiHandling: false,
                handoff: null,
                dueAt: null,
                enteredStageAt: at,
                lastInteractionAt: at,
                createdAt: at,
                history: [
                  {
                    id: `${id}_c`,
                    at,
                    author: AUTHOR,
                    text: "Card criado manualmente",
                    stageId: data.stageId,
                  },
                ],
              },
            });
            setCreatingIn(null);
          }}
        />
      )}
    </div>
  );
}
