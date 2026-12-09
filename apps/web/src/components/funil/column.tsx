import { useDroppable } from "@dnd-kit/core";
import type { CSSProperties, ReactNode } from "react";
import type { Deal } from "../../features/deals/types.ts";
import type { Stage } from "../../features/pipelines/types.ts";
import { formatInt, formatMoney } from "../../lib/format.ts";
import { cn } from "../../lib/utils.ts";
import { KIND_LABEL, sumValues } from "./deal-meta.ts";

/** Cabeçalho da etapa (padrão Pipefy): faixa na cor da etapa, nome, contagem, tipo e soma. */
function StageHead({ stage, deals }: { stage: Stage; deals: Deal[] }) {
  const sum = sumValues(deals);
  const tag = stage.isInitial ? "inicial" : KIND_LABEL[stage.kind];
  return (
    <div className="kcol-head">
      <div className="kcol-title">
        <h2 className="kcol-name">{stage.name}</h2>
        <span className="kcol-count num">
          {formatInt(deals.length)}
          <span className="sr-only"> {deals.length === 1 ? "card" : "cards"}</span>
        </span>
        {tag ? <span className="kcol-kind">{tag}</span> : null}
        <span className="kcol-sum num">
          {sum === null ? null : (
            <>
              <span className="sr-only">Soma: </span>
              {formatMoney(sum)}
            </>
          )}
        </span>
      </div>
    </div>
  );
}

/** Área que recebe cards soltos (droppable) com a lista rolável da etapa. */
export function StageDrop({
  stage,
  deals,
  disabled,
  empty,
  compact = false,
  children,
}: {
  stage: Stage;
  deals: Deal[];
  disabled: boolean;
  empty: string;
  compact?: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id, data: { stage }, disabled });
  return (
    <section
      ref={setNodeRef}
      className={cn("kcol-stage", compact && "kcol-stage--compact", isOver && "is-over")}
      style={{ "--stage": stage.color } as CSSProperties}
      aria-label={`Etapa ${stage.name}`}
    >
      <StageHead stage={stage} deals={deals} />
      <div className="kcol-list">
        {deals.length ? children : <div className="kcol-empty">{empty}</div>}
      </div>
    </section>
  );
}
