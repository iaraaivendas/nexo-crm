import { type FormEvent, useId, useState } from "react";
import { useCreateDeal } from "../../features/deals/api.ts";
import type { Pipeline } from "../../features/pipelines/types.ts";
import { ContactPicker } from "../contact-picker.tsx";
import { handlePlanLimit } from "../plan-limit-dialog.tsx";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";
import { Input, Select } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { toast } from "../ui/toast.tsx";

/** Novo card: escolhe o contato, a etapa (padrão: a inicial) e, se quiser, o valor. */
export function NewDealDialog({
  open,
  onOpenChange,
  pipeline,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pipeline: Pipeline;
}) {
  const id = useId();
  const stages = [...pipeline.stages].sort((a, b) => a.order - b.order);
  const [contactId, setContactId] = useState<string | null>(null);
  const [stageId, setStageId] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const create = useCreateDeal();
  const initial = stages.find((s) => s.isInitial) ?? stages[0];
  const stage = stages.find((s) => s.id === stageId) ?? initial;

  const reset = () => {
    setContactId(null);
    setStageId("");
    setValue("");
    setError(null);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!contactId) {
      setError("Escolha o contato do card.");
      return;
    }
    const n = value.trim() ? Number(value.replace(/\./g, "").replace(",", ".")) : null;
    if (n !== null && !Number.isFinite(n)) {
      setError("Valor inválido. Use só números, como 1500 ou 1500,50.");
      return;
    }
    create.mutate(
      { pipelineId: pipeline.id, stageId: stage?.id, contactId, value: n },
      {
        onSuccess: (d) => {
          toast(`Card de ${d.contact.name} criado em ${stage?.name ?? "Novo"}.`);
          reset();
          onOpenChange(false);
        },
        onError: (err) => {
          if (!handlePlanLimit(err)) setError(errorMessage(err));
        },
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) reset();
        onOpenChange(v);
      }}
    >
      <DialogContent
        title="Novo card"
        description={`No funil ${pipeline.name}.`}
        initialFocus="input"
      >
        <form className="form-stack" onSubmit={submit}>
          <ContactPicker
            value={contactId}
            onPick={(c) => {
              setContactId(c.id);
              setError(null);
            }}
          />
          <div className="form-row">
            <Field label="Etapa" htmlFor={`${id}-etapa`}>
              <Select
                id={`${id}-etapa`}
                value={stage?.id ?? ""}
                onChange={(e) => setStageId(e.target.value)}
              >
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Valor (R$)" htmlFor={`${id}-valor`}>
              <Input
                id={`${id}-valor`}
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="0"
              />
            </Field>
          </div>
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={create.isPending}>
              Criar card
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
