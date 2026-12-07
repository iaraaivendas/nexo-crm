import { Search } from "lucide-react";
import { type FormEvent, useDeferredValue, useId, useState } from "react";
import { useContacts } from "../../features/contacts/api.ts";
import { useCreateDeal } from "../../features/deals/api.ts";
import type { Pipeline } from "../../features/pipelines/types.ts";
import { formatPhone } from "../../lib/format.ts";
import { cn } from "../../lib/utils.ts";
import { Avatar } from "../avatar.tsx";
import { handlePlanLimit } from "../plan-limit-dialog.tsx";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";
import { Input, Select } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { SkeletonLines } from "../ui/reveal.tsx";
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
  const [q, setQ] = useState("");
  const deferred = useDeferredValue(q.trim());
  const contacts = useContacts({ q: deferred || undefined, limit: 6 });
  const [contactId, setContactId] = useState<string | null>(null);
  const [stageId, setStageId] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const create = useCreateDeal();
  const initial = stages.find((s) => s.isInitial) ?? stages[0];
  const stage = stages.find((s) => s.id === stageId) ?? initial;

  const reset = () => {
    setQ("");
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
          <div className="field">
            <label className="field-label" htmlFor={`${id}-busca`}>
              Contato
            </label>
            <div className="search-field">
              <Search aria-hidden="true" />
              <Input
                id={`${id}-busca`}
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Nome ou número"
                autoComplete="off"
              />
            </div>
          </div>
          <div className="pick-list pick-list--short" aria-busy={contacts.isFetching}>
            {contacts.isLoading ? (
              <SkeletonLines rows={3} />
            ) : contacts.data?.items.length ? (
              <ul aria-label="Contatos encontrados">
                {contacts.data.items.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className={cn("pick-item", contactId === c.id && "is-picked")}
                      aria-pressed={contactId === c.id}
                      onClick={() => {
                        setContactId(c.id);
                        setError(null);
                      }}
                    >
                      <Avatar name={c.name} size={32} />
                      <span className="pick-main">
                        <span className="ellipsis">{c.name}</span>
                        <span className="mono muted">{formatPhone(c.phone)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted" style={{ fontSize: 13, padding: "8px 2px" }}>
                Nenhum contato encontrado.
              </p>
            )}
          </div>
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
