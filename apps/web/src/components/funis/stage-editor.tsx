import {
  type Announcements,
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { requiredPlanFor } from "@nexo/shared";
import { GripVertical, Lock, Plus, Trash2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useSaveStages } from "../../features/pipelines/api.ts";
import type { Pipeline, StageInput, StageKind } from "../../features/pipelines/types.ts";
import { ApiError, apiErrorCode, validationIssues } from "../../lib/api.ts";
import { cn } from "../../lib/utils.ts";
import { handlePlanLimit, showPlanLimit } from "../plan-limit-dialog.tsx";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Input, Select } from "../ui/input.tsx";
import { toast } from "../ui/toast.tsx";
import { Tooltip } from "../ui/tooltip.tsx";

interface Draft extends StageInput {
  uid: string;
  usedByAgent: boolean;
  /** chave segue o nome até a pessoa mexer nela (só em etapa nova) */
  autoKey: boolean;
}

const KIND_LABEL: Record<StageKind, string> = {
  open: "Em andamento",
  won: "Ganho",
  lost: "Perda",
};
const PALETTE = [
  "#9FB1B1",
  "#7AA7C7",
  "#C9A227",
  "#C26A0E",
  "#0E6E63",
  "#14262B",
  "#B3261E",
  "#B9C6C4",
];

/** "pela Ana" / "pelo agente Sofia" */
export function agentPhrase(name: string | null): string {
  return !name || name === "Ana" ? "pela Ana" : `pelo agente ${name}`;
}

export function slugKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function fromPipeline(p: Pipeline): Draft[] {
  return [...p.stages]
    .sort((a, b) => a.order - b.order)
    .map((s) => ({
      uid: s.id,
      id: s.id,
      name: s.name,
      key: s.key,
      color: s.color,
      order: s.order,
      kind: s.kind,
      isInitial: s.isInitial,
      usedByAgent: s.usedByAgent,
      autoKey: false,
    }));
}

const same = (a: Draft[], b: Draft[]) =>
  a.length === b.length &&
  a.every((s, i) => {
    const o = b[i];
    return (
      o &&
      s.uid === o.uid &&
      s.name === o.name &&
      s.key === o.key &&
      s.color === o.color &&
      s.kind === o.kind &&
      s.isInitial === o.isInitial
    );
  });

const POINTER = { activationConstraint: { distance: 4 } };

/** Etapas do funil: arrastar (ou setas do teclado na alça) para reordenar, cor, nome, chave, tipo e inicial. */
export function StageEditor({
  pipeline,
  limit,
  agentName,
  readOnly,
}: {
  pipeline: Pipeline;
  limit: number;
  agentName: string | null;
  readOnly: boolean;
}) {
  const id = useId();
  const save = useSaveStages();
  const [base, setBase] = useState(() => fromPipeline(pipeline));
  const [stages, setStages] = useState(base);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const dirty = !same(stages, base);
  const sensors = useSensors(
    useSensor(PointerSensor, POINTER),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const nameOf = (uid: unknown) => stages.find((s) => s.uid === uid)?.name || "etapa";
  const posOf = (uid: unknown) => stages.findIndex((s) => s.uid === uid) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Etapa ${nameOf(active.id)} pega, posição ${posOf(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over
        ? `${nameOf(active.id)} sobre a posição ${posOf(over.id)}.`
        : `${nameOf(active.id)} fora da lista.`,
    onDragEnd: ({ active, over }) =>
      over
        ? `${nameOf(active.id)} solta na posição ${posOf(over.id)}.`
        : `${nameOf(active.id)} solta.`,
    onDragCancel: ({ active }) => `Reordenação cancelada. ${nameOf(active.id)} voltou ao lugar.`,
  };

  const patch = (uid: string, next: Partial<Draft>) => {
    setError(null);
    setStages((list) =>
      list.map((s) => {
        if (s.uid !== uid) return next.isInitial ? { ...s, isInitial: false } : s;
        const merged = { ...s, ...next };
        if (next.name !== undefined && s.autoKey) merged.key = slugKey(next.name);
        return merged;
      }),
    );
  };

  const add = () => {
    if (stages.length + 1 > limit) {
      const plan = requiredPlanFor("stagesPerPipeline", stages.length + 1);
      if (plan) showPlanLimit("stagesPerPipeline", plan);
      else toast.error(`Um funil comporta até ${limit} etapas.`);
      return;
    }
    seq.current += 1;
    const uid = `nova-${seq.current}`;
    setStages((list) => {
      const lostAt = list.findIndex((s) => s.kind === "lost");
      const draft: Draft = {
        uid,
        name: "",
        key: "",
        color: PALETTE[list.length % PALETTE.length] ?? "#9FB1B1",
        order: 0,
        kind: "open",
        isInitial: false,
        usedByAgent: false,
        autoKey: true,
      };
      // etapa nova entra antes das etapas de perda
      const at = lostAt === -1 ? list.length : lostAt;
      return [...list.slice(0, at), draft, ...list.slice(at)];
    });
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>(`[data-stage="${uid}"] .stage-name`)?.focus(),
    );
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    setStages((list) => {
      const from = list.findIndex((s) => s.uid === active.id);
      const to = list.findIndex((s) => s.uid === over.id);
      return arrayMove(list, from, to);
    });
  };

  const submit = () => {
    const names = stages.map((s) => s.name.trim());
    if (names.some((n) => !n)) return setError("Toda etapa precisa de nome.");
    const keys = stages.map((s) => s.key || slugKey(s.name));
    if (keys.some((k) => !/^[a-z0-9_]+$/.test(k)))
      return setError("A chave usa só letras minúsculas, números e _ (ex.: pre_reservado).");
    if (new Set(keys).size !== keys.length) return setError("Duas etapas estão com a mesma chave.");
    if (stages.filter((s) => s.isInitial).length !== 1)
      return setError("Marque qual etapa é a inicial.");
    const body: StageInput[] = stages.map((s, i) => ({
      ...(s.id ? { id: s.id } : {}),
      name: s.name.trim(),
      key: keys[i] ?? "",
      color: s.color,
      order: i,
      kind: s.kind,
      isInitial: s.isInitial,
    }));
    save.mutate(
      { id: pipeline.id, stages: body },
      {
        onSuccess: (p) => {
          const next = fromPipeline(p);
          setBase(next);
          setStages(next);
          toast(`Etapas de ${p.name} salvas.`);
        },
        onError: (e) => {
          if (handlePlanLimit(e)) return;
          const code = apiErrorCode(e);
          const body =
            e instanceof ApiError ? (e.body as { stageId?: string; count?: number }) : {};
          const stageName = base.find((s) => s.id === body.stageId)?.name ?? "essa etapa";
          if (code === "stage_has_deals")
            setError(
              `A etapa ${stageName} tem ${body.count ?? "alguns"} cards. Mova os cards para outra etapa antes de apagá-la.`,
            );
          else if (code === "stage_in_use")
            setError(
              `A etapa ${stageName} é usada ${agentPhrase(agentName)} e não pode ser apagada.`,
            );
          else if (code === "read_only") setError("Este funil está só leitura no plano atual.");
          else setError(validationIssues(e).stages ?? errorMessage(e));
        },
      },
    );
  };

  return (
    <div className="stage-editor">
      <div className="stage-head label" aria-hidden="true">
        <span className="stage-h-name">Etapa</span>
        <span className="stage-h-key">Chave</span>
        <span className="stage-h-kind">Tipo</span>
        <span className="stage-h-init">Inicial</span>
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
        accessibility={{
          announcements,
          screenReaderInstructions: {
            draggable:
              "Para mover a etapa, aperte espaço, use as setas para cima e para baixo e aperte espaço de novo para soltar. Esc cancela.",
          },
        }}
      >
        <SortableContext items={stages.map((s) => s.uid)} strategy={verticalListSortingStrategy}>
          <ol className="stage-list" aria-label={`Etapas de ${pipeline.name}`}>
            {stages.map((s) => (
              <StageRow
                key={s.uid}
                stage={s}
                group={`${id}-inicial`}
                agentName={agentName}
                readOnly={readOnly}
                onChange={(next) => patch(s.uid, next)}
                onRemove={() => setStages((list) => list.filter((x) => x.uid !== s.uid))}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="stage-actions">
        <Button onClick={add} disabled={readOnly}>
          <Plus aria-hidden="true" />
          Adicionar etapa
        </Button>
        <span className="muted num stage-count">
          {stages.length} de {limit} etapas
        </span>
        <span className="stage-spacer" />
        {dirty ? (
          <Button
            variant="ghost"
            onClick={() => {
              setStages(base);
              setError(null);
            }}
          >
            Descartar
          </Button>
        ) : null}
        <Button variant="primary" onClick={submit} disabled={readOnly || !dirty || save.isPending}>
          Salvar etapas
        </Button>
      </div>
    </div>
  );
}

function StageRow({
  stage,
  group,
  agentName,
  readOnly,
  onChange,
  onRemove,
}: {
  stage: Draft;
  group: string;
  agentName: string | null;
  readOnly: boolean;
  onChange: (next: Partial<Draft>) => void;
  onRemove: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: stage.uid, disabled: readOnly });
  const label = stage.name.trim() || "nova etapa";
  const who = agentPhrase(agentName);
  return (
    <li
      ref={setNodeRef}
      data-stage={stage.uid}
      className={cn("stage-row", isDragging && "is-dragging")}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="stage-grip"
        aria-label={`Mover ${label}`}
        disabled={readOnly}
        {...attributes}
        {...listeners}
      >
        <GripVertical aria-hidden="true" />
      </button>
      <input
        type="color"
        className="stage-color"
        value={stage.color}
        aria-label={`Cor de ${label}`}
        disabled={readOnly}
        onChange={(e) => onChange({ color: e.target.value })}
      />
      <Input
        className="stage-name"
        value={stage.name}
        aria-label="Nome da etapa"
        placeholder="Nome da etapa"
        disabled={readOnly}
        onChange={(e) => onChange({ name: e.target.value })}
      />
      <Input
        className="stage-key mono"
        value={stage.key}
        aria-label={`Chave técnica de ${label}`}
        placeholder="chave"
        spellCheck={false}
        autoCapitalize="off"
        disabled={readOnly || stage.usedByAgent}
        onChange={(e) => onChange({ key: e.target.value, autoKey: false })}
      />
      <Select
        className="stage-kind"
        value={stage.kind}
        aria-label={`Tipo de ${label}`}
        disabled={readOnly}
        onChange={(e) => onChange({ kind: e.target.value as StageKind })}
      >
        {(Object.keys(KIND_LABEL) as StageKind[]).map((k) => (
          <option key={k} value={k}>
            {KIND_LABEL[k]}
          </option>
        ))}
      </Select>
      <label className="stage-initial">
        <input
          type="radio"
          name={group}
          checked={stage.isInitial}
          disabled={readOnly || stage.kind !== "open"}
          onChange={() => onChange({ isInitial: true })}
        />
        <span className="sr-only">{label} é a etapa inicial</span>
        <span aria-hidden="true" className="stage-initial-text">
          Inicial
        </span>
      </label>
      <span className="stage-act">
        {stage.usedByAgent ? (
          <Tooltip label={`Usada ${who}. Pode renomear, não apagar.`}>
            <button type="button" className="stage-lock" aria-label={`${label}: usada ${who}`}>
              <Lock aria-hidden="true" />
            </button>
          </Tooltip>
        ) : (
          <button
            type="button"
            className="stage-remove"
            aria-label={`Apagar ${label}`}
            disabled={readOnly || stage.isInitial}
            onClick={onRemove}
          >
            <Trash2 aria-hidden="true" />
          </button>
        )}
      </span>
    </li>
  );
}
