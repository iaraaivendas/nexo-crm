import { Plus, X } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { useCreateAgent } from "../../features/superadmin/api.ts";
import type { OrgPipeline } from "../../features/superadmin/types.ts";
import { validationIssues } from "../../lib/api.ts";
import { handlePlanLimit } from "../plan-limit-dialog.tsx";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";
import { Input, Select } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { toast } from "../ui/toast.tsx";

type Pair = { from: string; to: string };

/** Campos que a Ana manda no evento e onde caem no card (o padrão do RA-15). */
const DEFAULT_FIELDS: Pair[] = ["procedimento", "unidade", "temperatura", "pre_reserva"].map(
  (k) => ({ from: k, to: k }),
);

const stagePairs = (p: OrgPipeline | undefined): Pair[] =>
  (p?.stages ?? []).map((s) => ({ from: s.key, to: s.key }));

/** Cria o agente: funil alvo, mapa `status_funil → etapa` e mapa de campos. */
export function AgentDialog({
  orgId,
  pipelines,
  open,
  onOpenChange,
  onCreated,
}: {
  orgId: string;
  pipelines: OrgPipeline[];
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: (agent: { id: string; name: string }) => void;
}) {
  const id = useId();
  const create = useCreateAgent(orgId);
  const [name, setName] = useState("Ana");
  const [pipelineId, setPipelineId] = useState(pipelines[0]?.id ?? "");
  const [stages, setStages] = useState<Pair[]>(() => stagePairs(pipelines[0]));
  const [fields, setFields] = useState<Pair[]>(DEFAULT_FIELDS);
  const [error, setError] = useState<string | null>(null);
  const pipeline = pipelines.find((p) => p.id === pipelineId);

  const close = (v: boolean) => {
    if (!v) {
      setName("Ana");
      setPipelineId(pipelines[0]?.id ?? "");
      setStages(stagePairs(pipelines[0]));
      setFields(DEFAULT_FIELDS);
      setError(null);
    }
    onOpenChange(v);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Dê um nome ao agente.");
    if (!pipeline) return setError("Escolha o funil que o agente move.");
    const stageMap = Object.fromEntries(
      stages.filter((s) => s.from.trim() && s.to).map((s) => [s.from.trim(), s.to]),
    );
    if (!Object.keys(stageMap).length) return setError("Mapeie ao menos uma etapa.");
    const fieldMap = Object.fromEntries(
      fields.filter((f) => f.from.trim() && f.to.trim()).map((f) => [f.from.trim(), f.to.trim()]),
    );
    create.mutate(
      { name: name.trim(), pipelineId: pipeline.id, stageMap, fieldMap },
      {
        onSuccess: (a) => {
          toast(`Agente ${a.name} criado. Gere a chave de API para ligar.`);
          close(false);
          onCreated(a);
        },
        onError: (err) => {
          if (handlePlanLimit(err)) return close(false);
          const issues = validationIssues(err);
          setError(issues.name ?? issues.pipelineId ?? errorMessage(err));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        title="Novo agente"
        description="O agente move cards e preenche campos pela API. A chave é gerada depois."
        initialFocus="input"
        wide
      >
        <form className="form-stack" onSubmit={submit} noValidate>
          <div className="form-row">
            <Field label="Nome" htmlFor={`${id}-nome`}>
              <Input id={`${id}-nome`} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Funil que ele move" htmlFor={`${id}-funil`}>
              <Select
                id={`${id}-funil`}
                value={pipelineId}
                onChange={(e) => {
                  setPipelineId(e.target.value);
                  setStages(stagePairs(pipelines.find((p) => p.id === e.target.value)));
                }}
              >
                {pipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <fieldset className="map-set">
            <legend className="field-label">Mapa de etapas (status_funil → etapa)</legend>
            {stages.map((s, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: linhas do formulário sem id
              <div key={i} className="map-row">
                <Input
                  className="mono"
                  value={s.from}
                  aria-label={`Status ${i + 1} enviado pelo agente`}
                  placeholder="status_funil"
                  onChange={(e) =>
                    setStages((l) =>
                      l.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)),
                    )
                  }
                />
                <span aria-hidden="true" className="muted">
                  →
                </span>
                <Select
                  value={s.to}
                  aria-label={`Etapa para o status ${s.from || i + 1}`}
                  onChange={(e) =>
                    setStages((l) => l.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))
                  }
                >
                  {pipeline?.stages.map((st) => (
                    <option key={st.key} value={st.key}>
                      {st.name}
                    </option>
                  ))}
                </Select>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Tirar ${s.from || "esta linha"} do mapa`}
                  onClick={() => setStages((l) => l.filter((_, j) => j !== i))}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
            ))}
            <button
              type="button"
              className="link link--sm map-add"
              onClick={() =>
                setStages((l) => [...l, { from: "", to: pipeline?.stages[0]?.key ?? "" }])
              }
            >
              <Plus aria-hidden="true" />
              Status
            </button>
          </fieldset>

          <fieldset className="map-set">
            <legend className="field-label">Campos (do evento → do card)</legend>
            {fields.map((f, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: linhas do formulário sem id
              <div key={i} className="map-row">
                <Input
                  className="mono"
                  value={f.from}
                  aria-label={`Campo ${i + 1} do evento`}
                  onChange={(e) =>
                    setFields((l) =>
                      l.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)),
                    )
                  }
                />
                <span aria-hidden="true" className="muted">
                  →
                </span>
                <Input
                  className="mono"
                  value={f.to}
                  aria-label={`Campo do card para ${f.from || i + 1}`}
                  onChange={(e) =>
                    setFields((l) => l.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))
                  }
                />
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Tirar ${f.from || "esta linha"} dos campos`}
                  onClick={() => setFields((l) => l.filter((_, j) => j !== i))}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
            ))}
            <button
              type="button"
              className="link link--sm map-add"
              onClick={() => setFields((l) => [...l, { from: "", to: "" }])}
            >
              <Plus aria-hidden="true" />
              Campo
            </button>
          </fieldset>

          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button onClick={() => close(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={create.isPending}>
              Criar agente
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
