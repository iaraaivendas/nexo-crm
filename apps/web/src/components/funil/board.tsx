import {
  type Announcements,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { useCallback, useRef, useState } from "react";
import type { Deal } from "../../features/deals/types.ts";
import type { Pipeline, Stage } from "../../features/pipelines/types.ts";
import { COARSE, useMedia } from "../../hooks/use-media.ts";
import { useNow } from "../../hooks/use-now.ts";
import { StageDrop } from "./column.tsx";
import { DealCard, DealCardBody } from "./deal-card.tsx";
import { splitStages } from "./deal-meta.ts";
import type { MoveTarget } from "./move-deal-menu.tsx";

/** opções fixas: um objeto novo a cada render recriaria os ouvintes de todos os cards */
const POINTER = { activationConstraint: { distance: 6 } };

const stageOf = (pipeline: Pipeline, id: unknown): Stage | undefined =>
  pipeline.stages.find((s) => s.id === id);

/**
 * Kanban: colunas por etapa (abertas e ganho); as etapas de perda ficam empilhadas na
 * coluna lateral, como no layout. Arrastar só com mouse/caneta; no toque, as colunas
 * rolam na horizontal e o card se move pelo menu.
 */
export function Board({
  pipeline,
  pipelines,
  deals,
  readOnly,
  onlyStageId,
  onMove,
}: {
  pipeline: Pipeline;
  pipelines: Pipeline[];
  deals: Deal[];
  readOnly: boolean;
  onlyStageId?: string;
  onMove: (deal: Deal, to: MoveTarget, via: "drag" | "menu") => void;
}) {
  const coarse = useMedia(COARSE);
  const now = useNow();
  const canDrag = !readOnly && !coarse;
  const sensors = useSensors(useSensor(PointerSensor, POINTER));
  const [active, setActive] = useState<Deal | null>(null);

  const { main, side } = splitStages(pipeline);
  const only = onlyStageId ? stageOf(pipeline, onlyStageId) : undefined;
  const mainStages = only ? (only.kind === "lost" ? [] : [only]) : main;
  const sideStages = only ? (only.kind === "lost" ? [only] : []) : side;
  const byStage = (id: string) => deals.filter((d) => d.stageId === id);
  const moveRef = useRef(onMove);
  moveRef.current = onMove;
  const menuMove = useCallback(
    (deal: Deal, to: MoveTarget) => moveRef.current(deal, to, "menu"),
    [],
  );

  const announcements: Announcements = {
    onDragStart: ({ active: a }) => {
      const d = a.data.current?.deal as Deal | undefined;
      return d ? `Card de ${d.contact.name} pego.` : undefined;
    },
    onDragOver: ({ over }) => {
      const s = stageOf(pipeline, over?.id);
      return s ? `Sobre a etapa ${s.name}.` : "Fora das etapas.";
    },
    onDragEnd: ({ active: a, over }) => {
      const d = a.data.current?.deal as Deal | undefined;
      const s = stageOf(pipeline, over?.id);
      return d && s
        ? `Card de ${d.contact.name} solto em ${s.name}.`
        : "Card solto fora das etapas.";
    },
    onDragCancel: () => "Movimento cancelado.",
  };

  const onDragStart = (e: DragStartEvent) =>
    setActive((e.active.data.current?.deal as Deal | undefined) ?? null);
  const onDragEnd = (e: DragEndEvent) => {
    setActive(null);
    const deal = e.active.data.current?.deal as Deal | undefined;
    const stage = stageOf(pipeline, e.over?.id);
    if (deal && stage && stage.id !== deal.stageId) onMove(deal, { stageId: stage.id }, "drag");
  };

  const card = (d: Deal) => (
    <DealCard
      key={d.id}
      deal={d}
      pipeline={pipeline}
      pipelines={pipelines}
      readOnly={readOnly}
      draggable={canDrag}
      now={now}
      onMove={menuMove}
    />
  );

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActive(null)}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable: "Para mover um card pelo teclado, use o botão Mover card e escolha a etapa.",
        },
      }}
    >
      <div className="kboard" data-dragging={active ? "true" : undefined}>
        {mainStages.map((s) => (
          <div key={s.id} className="kcol">
            <StageDrop
              stage={s}
              deals={byStage(s.id)}
              disabled={!canDrag}
              empty="Nenhum card nesta etapa."
            >
              {byStage(s.id).map(card)}
            </StageDrop>
          </div>
        ))}
        {sideStages.length ? (
          <div className="kcol kcol--side">
            {sideStages.map((s) => (
              <StageDrop
                key={s.id}
                stage={s}
                deals={byStage(s.id)}
                disabled={!canDrag}
                empty="Nenhum card aqui."
                compact
              >
                {byStage(s.id).map(card)}
              </StageDrop>
            ))}
          </div>
        ) : null}
      </div>
      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" }}>
        {active ? (
          <DealCardBody
            deal={active}
            pipeline={pipeline}
            pipelines={pipelines}
            readOnly={readOnly}
            draggable={false}
            now={now}
            onMove={menuMove}
            overlay
          />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
