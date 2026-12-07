import { Link } from "@tanstack/react-router";
import { ArrowRightLeft, UserRound } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import type { Deal } from "../../features/deals/types.ts";
import type { Pipeline } from "../../features/pipelines/types.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { Select } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";

export interface MoveTarget {
  stageId: string;
  pipelineId?: string;
}

/** "Mover para…": a forma de mover no celular e pelo teclado; também leva o card para outro funil. */
export function MoveDealMenu({
  deal,
  pipeline,
  pipelines,
  readOnly,
  onMove,
}: {
  deal: Deal;
  pipeline: Pipeline;
  pipelines: Pipeline[];
  readOnly: boolean;
  onMove: (deal: Deal, to: MoveTarget) => void;
}) {
  const [otherOpen, setOtherOpen] = useState(false);
  const stages = [...pipeline.stages].sort((a, b) => a.order - b.order);
  const others = pipelines.filter((p) => p.id !== pipeline.id && !p.archivedAt && !p.readOnly);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="kcard-menu"
            aria-label={`Mover card de ${deal.contact.name}`}
          >
            <ArrowRightLeft aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" label={`Ações do card de ${deal.contact.name}`}>
          {readOnly ? null : (
            <>
              <DropdownMenuLabel>Mover para</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={deal.stageId}
                onValueChange={(stageId) => {
                  if (stageId !== deal.stageId) onMove(deal, { stageId });
                }}
              >
                {stages.map((s) => (
                  <DropdownMenuRadioItem key={s.id} value={s.id}>
                    <span className="menu-dot" style={{ background: s.color }} aria-hidden="true" />
                    {s.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              {others.length ? (
                <DropdownMenuItem onSelect={() => setOtherOpen(true)}>
                  <ArrowRightLeft aria-hidden="true" />
                  Mover para outro funil…
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem asChild>
            <Link to="/contatos/$id" params={{ id: deal.contact.id }}>
              <UserRound aria-hidden="true" />
              Abrir ficha do contato
            </Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {others.length ? (
        <MoveToPipelineDialog
          open={otherOpen}
          onOpenChange={setOtherOpen}
          deal={deal}
          pipelines={others}
          onMove={onMove}
        />
      ) : null}
    </>
  );
}

function MoveToPipelineDialog({
  open,
  onOpenChange,
  deal,
  pipelines,
  onMove,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deal: Deal;
  pipelines: Pipeline[];
  onMove: (deal: Deal, to: MoveTarget) => void;
}) {
  const id = useId();
  const [pipelineId, setPipelineId] = useState(pipelines[0]?.id ?? "");
  const target = pipelines.find((p) => p.id === pipelineId) ?? pipelines[0];
  const stages = [...(target?.stages ?? [])].sort((a, b) => a.order - b.order);
  const initial = stages.find((s) => s.isInitial) ?? stages[0];
  const [stageId, setStageId] = useState(initial?.id ?? "");
  const stage = stages.find((s) => s.id === stageId) ?? initial;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!target || !stage) return;
    onMove(deal, { pipelineId: target.id, stageId: stage.id });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Mover para outro funil"
        description={`O card de ${deal.contact.name} sai deste funil e a mudança fica na linha do tempo.`}
      >
        <form className="form-stack" onSubmit={submit}>
          <Field label="Funil" htmlFor={`${id}-funil`}>
            <Select
              id={`${id}-funil`}
              value={target?.id ?? ""}
              onChange={(e) => {
                const next = pipelines.find((p) => p.id === e.target.value);
                setPipelineId(e.target.value);
                const first = next?.stages.find((s) => s.isInitial) ?? next?.stages[0];
                setStageId(first?.id ?? "");
              }}
            >
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Etapa" htmlFor={`${id}-etapa`}>
            <Select
              id={`${id}-etapa`}
              value={stage?.id ?? ""}
              onChange={(e) => setStageId(e.target.value)}
            >
              {stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.isInitial ? " (inicial)" : ""}
                </option>
              ))}
            </Select>
          </Field>
          <DialogFooter>
            <Button type="button" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={!target || !stage}>
              Mover card
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
