import { useRef } from "react";
import { IconArrowLeft, IconArrowRight, IconX } from "../icons.tsx";
import { splitStages } from "./funil-state.ts";
import { stageVars, useEscape } from "./parts.tsx";
import type { Stage } from "./types.ts";

/**
 * Lista do "Mover card para fase" do Pipefy: fases seguintes como pílulas no tom da fase (→),
 * divisória, fases anteriores como pílulas contornadas (←).
 */
export function MoveStageList({
  stages,
  currentId,
  onMove,
}: {
  stages: Stage[];
  currentId: string;
  onMove: (stageId: string) => void;
}) {
  const { next, previous } = splitStages(stages, currentId);
  return (
    <div className="flex flex-col gap-2">
      {next.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onMove(s.id)}
          style={stageVars(s.color)}
          className="flex h-10 items-center justify-between gap-2 rounded-full border border-[color-mix(in_srgb,var(--stage)_30%,white)] bg-[color-mix(in_srgb,var(--stage)_10%,white)] px-4 text-left text-[13px] font-medium text-[color-mix(in_srgb,var(--stage)_85%,black)] transition-colors hover:bg-[color-mix(in_srgb,var(--stage)_18%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--stage)"
        >
          <span className="truncate">{s.name}</span>
          <IconArrowRight size={16} className="shrink-0" />
        </button>
      ))}
      {next.length > 0 && previous.length > 0 && <hr className="my-3 border-line" />}
      {previous.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onMove(s.id)}
          className="flex h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-left text-[13px] font-medium text-ink transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <IconArrowLeft size={16} className="shrink-0 text-ink-2" />
          <span className="truncate">{s.name}</span>
        </button>
      ))}
      {next.length === 0 && previous.length === 0 && (
        <p className="text-sm text-ink-2">Este funil tem uma fase só.</p>
      )}
    </div>
  );
}

/** Diálogo usado no celular (botão fixo "Mover para fase"). */
export function MoveStageDialog({
  stages,
  currentId,
  onMove,
  onClose,
}: {
  stages: Stage[];
  currentId: string;
  onMove: (stageId: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-[60] flex items-stretch justify-center p-2 sm:items-center sm:p-6">
      <button
        type="button"
        aria-label="Fechar"
        onClick={onClose}
        className="absolute inset-0 bg-[rgba(20,38,43,0.45)]"
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-title"
        className="relative w-full overflow-y-auto rounded-xl bg-white p-6 shadow-2xl sm:max-h-[85dvh] sm:max-w-[440px]"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <h2 id="move-title" className="text-xl font-semibold text-ink">
            Mover card para fase
          </h2>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className="-mt-1 -mr-2 flex size-8 items-center justify-center rounded text-ink-2 hover:bg-chip"
          >
            <IconX size={18} />
          </button>
        </div>
        <MoveStageList
          stages={stages}
          currentId={currentId}
          onMove={(id) => {
            onMove(id);
            onClose();
          }}
        />
      </div>
    </div>
  );
}
