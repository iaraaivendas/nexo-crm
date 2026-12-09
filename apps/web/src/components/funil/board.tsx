import { useState } from "react";
import { IconAlarm, IconPlus } from "../icons.tsx";
import { DealCard } from "./deal-card.tsx";
import { formatBRL } from "./format.ts";
import { columnTotals } from "./funil-state.ts";
import { stageVars } from "./parts.tsx";
import type { Deal, Member, Pipeline, Stage } from "./types.ts";

function Column({
  stage,
  deals,
  members,
  now,
  draggingId,
  isFirst,
  onOpen,
  onCreate,
  onDrop,
  setDraggingId,
}: {
  stage: Stage;
  deals: Deal[];
  members: Member[];
  now: number;
  draggingId: string | null;
  isFirst: boolean;
  onOpen: (id: string) => void;
  onCreate: (stageId: string) => void;
  onDrop: (dealId: string, stageId: string) => void;
  setDraggingId: (id: string | null) => void;
}) {
  const [over, setOver] = useState(false);
  const { count, sum } = columnTotals(deals);
  const lateCount = deals.filter((d) => d.dueAt && new Date(d.dueAt).getTime() < now).length;

  return (
    <section
      aria-label={`Fase ${stage.name}`}
      data-stage-id={stage.id}
      style={stageVars(stage.color)}
      className="flex h-full w-[280px] shrink-0 flex-col"
    >
      <header className="flex h-10 shrink-0 items-center gap-1 rounded border border-[#dcd6ca] bg-white pt-0.5 pr-1 pl-2 shadow-[inset_0_3px_0_0_var(--stage)]">
        <h2
          title={stage.name}
          className="min-w-0 truncate rounded px-1 py-0.5 text-sm font-medium leading-5 text-[color-mix(in_srgb,var(--stage)_88%,black)]"
        >
          {stage.name}
        </h2>
        <span className="shrink-0 rounded bg-chip px-1 text-[13px] leading-4 text-ink">
          {count}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {sum > 0 && <span className="text-xs text-ink-2">{formatBRL(sum)}</span>}
          {lateCount > 0 && (
            <span title={`${lateCount} card(s) atrasado(s)`} className="text-danger">
              <IconAlarm size={16} />
            </span>
          )}
          {isFirst && (
            <button
              type="button"
              aria-label={`Criar card em ${stage.name}`}
              onClick={() => onCreate(stage.id)}
              className="flex size-7 items-center justify-center rounded text-ink-2 hover:bg-chip hover:text-ink"
            >
              <IconPlus size={16} />
            </button>
          )}
        </span>
      </header>

      {/* biome-ignore lint/a11y/noStaticElementInteractions: alvo de soltar do arrastar com mouse; no teclado e no toque o card muda de fase por "Mover para fase". */}
      <div
        onDragOver={(e) => {
          if (!draggingId) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const id = e.dataTransfer.getData("text/plain") || draggingId;
          if (id) onDrop(id, stage.id);
          setDraggingId(null);
        }}
        className={`mt-2 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto rounded px-3 pt-3 pb-3 transition-colors duration-150 ${over ? "bg-paper-2 outline-2 outline-dashed -outline-offset-2 outline-[color-mix(in_srgb,var(--stage)_45%,white)]" : "bg-paper"}`}
      >
        {deals.map((d) => (
          <DealCard
            key={d.id}
            deal={d}
            members={members}
            now={now}
            dragging={draggingId === d.id}
            onOpen={() => onOpen(d.id)}
            onDragStart={() => setDraggingId(d.id)}
            onDragEnd={() => setDraggingId(null)}
          />
        ))}
        {deals.length === 0 && (
          <p className="px-1 pt-1 text-xs text-ink-3">
            {over ? "Solte para mover para esta fase" : "Nenhum card nesta fase"}
          </p>
        )}
      </div>
    </section>
  );
}

export function Board({
  pipeline,
  deals,
  members,
  now,
  onOpen,
  onCreate,
  onMove,
}: {
  pipeline: Pipeline;
  deals: Deal[];
  members: Member[];
  now: number;
  onOpen: (id: string) => void;
  onCreate: (stageId: string) => void;
  onMove: (dealId: string, stageId: string) => void;
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  return (
    <div className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden">
      <div className="flex h-full w-max gap-2 px-6 pt-4 pb-20">
        {pipeline.stages.map((s, i) => (
          <Column
            key={s.id}
            stage={s}
            deals={deals.filter((d) => d.stageId === s.id)}
            members={members}
            now={now}
            draggingId={draggingId}
            isFirst={i === 0}
            onOpen={onOpen}
            onCreate={onCreate}
            onDrop={onMove}
            setDraggingId={setDraggingId}
          />
        ))}
      </div>
    </div>
  );
}
