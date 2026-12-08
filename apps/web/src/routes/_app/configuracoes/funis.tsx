import { PLAN_LABELS, requiredPlanFor } from "@nexo/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Archive, ChevronRight, Lock, Plus, TriangleAlert } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { CfgCard } from "../../../components/config/parts.tsx";
import { agentPhrase, StageEditor } from "../../../components/funis/stage-editor.tsx";
import { handlePlanLimit, showPlanLimit } from "../../../components/plan-limit-dialog.tsx";
import { EmptyState, ErrorState, errorMessage } from "../../../components/states.tsx";
import { Accordion } from "../../../components/ui/accordion.tsx";
import { Button } from "../../../components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../../../components/ui/dialog.tsx";
import { Input } from "../../../components/ui/input.tsx";
import { Field } from "../../../components/ui/label.tsx";
import { SkeletonLines } from "../../../components/ui/reveal.tsx";
import { Switch } from "../../../components/ui/switch.tsx";
import { toast } from "../../../components/ui/toast.tsx";
import { useAgents } from "../../../features/agents/api.ts";
import { useSession } from "../../../features/auth/api.ts";
import {
  useCreatePipeline,
  usePipelines,
  useUpdatePipeline,
} from "../../../features/pipelines/api.ts";
import type { Pipeline } from "../../../features/pipelines/types.ts";
import { apiErrorCode, validationIssues } from "../../../lib/api.ts";
import { countLabel, formatDate, formatInt } from "../../../lib/format.ts";
import { cn } from "../../../lib/utils.ts";

type Search = { pipelineId?: string };

export const Route = createFileRoute("/_app/configuracoes/funis")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    pipelineId: typeof s.pipelineId === "string" && s.pipelineId ? s.pipelineId : undefined,
  }),
  component: FunisPage,
});

function FunisPage() {
  const session = useSession();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const pipelines = usePipelines();
  const agents = useAgents();
  const update = useUpdatePipeline();
  const [creating, setCreating] = useState(false);
  const org = session.organization;
  if (!org) return null;

  const all = pipelines.data ?? [];
  const active = all.filter((p) => !p.archivedAt);
  const archived = all.filter((p) => p.archivedAt);
  const selected =
    active.find((p) => p.id === search.pipelineId) ??
    active.find((p) => p.isDefault) ??
    active[0] ??
    null;
  const limit = org.limits.pipelines;
  const planLabel = PLAN_LABELS[org.plan];
  const agentOf = (p: Pipeline) => agents.data?.find((a) => a.pipeline.id === p.id)?.name ?? null;

  const select = (id: string) =>
    void navigate({ search: (prev) => ({ ...prev, pipelineId: id }), replace: true });

  const overLimit = (needed: number) => {
    if (limit === null || needed <= limit) return false;
    const plan = requiredPlanFor("pipelines", needed);
    if (plan) showPlanLimit("pipelines", plan);
    else toast.error(`O plano ${planLabel} comporta até ${limit} pipelines.`);
    return true;
  };

  const unarchive = (p: Pipeline) => {
    if (overLimit(active.length + 1)) return;
    update.mutate(
      { id: p.id, archivedAt: null },
      {
        onSuccess: () => {
          toast(`${p.name} voltou para o Funil.`);
          select(p.id);
        },
        onError: (e) => {
          if (!handlePlanLimit(e)) toast.error(errorMessage(e));
        },
      },
    );
  };

  return (
    <div className="cfg-split">
      <div className="cfg-stack">
        <CfgCard
          labelledBy="cfg-funis"
          title="Funis"
          description={
            limit === null
              ? `${countLabel(active.length, "pipeline", "pipelines")} · ilimitados no plano ${planLabel}`
              : `${formatInt(active.length)} de ${formatInt(limit)} pipelines do plano ${planLabel}`
          }
          actions={
            <Button
              variant="primary"
              // Sem a lista não dá para saber se cabe mais um no plano: espera carregar.
              disabled={pipelines.isPending}
              onClick={() => {
                if (!overLimit(active.length + 1)) setCreating(true);
              }}
            >
              <Plus aria-hidden="true" />
              Novo pipeline
            </Button>
          }
        >
          {pipelines.isError ? (
            <ErrorState error={pipelines.error} onRetry={() => void pipelines.refetch()} />
          ) : pipelines.isLoading ? (
            <SkeletonLines rows={3} height={44} />
          ) : (
            <ul className="cfg-list plist" aria-label="Pipelines ativos">
              {active.map((p) => {
                const agent = agentOf(p);
                const current = p.id === selected?.id;
                return (
                  <li key={p.id}>
                    <Link
                      to="/configuracoes/funis"
                      search={{ pipelineId: p.id }}
                      replace
                      className={cn("prow", current && "is-current")}
                      aria-current={current ? "true" : undefined}
                    >
                      <span className="prow-swatch" aria-hidden="true">
                        {p.stages.slice(0, 6).map((s) => (
                          <i key={s.id} className="prow-dot" style={{ background: s.color }} />
                        ))}
                      </span>
                      <span className="prow-main">
                        <span className="prow-name">
                          <strong className="ellipsis">{p.name}</strong>
                          {p.isDefault ? <span className="chip chip-mute">padrão</span> : null}
                          {p.usedByAgent ? (
                            <span className="chip chip-ana">movido {agentPhrase(agent)}</span>
                          ) : null}
                          {p.readOnly ? (
                            <span className="chip chip-hand">
                              <Lock aria-hidden="true" />
                              só leitura
                            </span>
                          ) : null}
                        </span>
                        <span className="muted prow-meta">
                          {countLabel(p.stages.length, "etapa", "etapas")} ·{" "}
                          {countLabel(p.dealCount, "card", "cards")}
                          {p.autoCreateDeals && p.isDefault ? " · card automático ligado" : ""}
                        </span>
                      </span>
                      {current ? (
                        <span className="chip chip-ok prow-tag">Editando</span>
                      ) : (
                        <ChevronRight className="prow-go" aria-hidden="true" />
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {limit !== null && active.length >= limit ? (
            <p className="cfg-note muted">
              O plano {planLabel} comporta {countLabel(limit, "pipeline", "pipelines")}. Para criar
              outro, arquive um que não usa mais.
            </p>
          ) : null}
          {archived.length ? (
            <Accordion
              bare
              level={3}
              className="cfg-acc"
              title={countLabel(archived.length, "pipeline arquivado", "pipelines arquivados")}
            >
              <ul className="cfg-list" aria-label="Pipelines arquivados">
                {archived.map((p) => (
                  <li key={p.id} className="mrow">
                    <span className="mrow-icon" aria-hidden="true">
                      <Archive />
                    </span>
                    <span className="mrow-main">
                      <strong className="ellipsis">{p.name}</strong>
                      <span className="muted">
                        {countLabel(p.dealCount, "card guardado", "cards guardados")} · arquivado em{" "}
                        {formatDate(p.archivedAt ?? "")}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      className="mrow-action"
                      disabled={update.isPending}
                      onClick={() => unarchive(p)}
                    >
                      Desarquivar
                    </Button>
                  </li>
                ))}
              </ul>
            </Accordion>
          ) : null}
        </CfgCard>
      </div>

      {selected ? (
        <PipelineEditor
          key={selected.id}
          pipeline={selected}
          agentName={agentOf(selected)}
          limit={org.limits.stagesPerPipeline}
          planLabel={planLabel}
          onArchived={() => void navigate({ search: {}, replace: true })}
        />
      ) : pipelines.isSuccess ? (
        <section className="card cfg-card">
          <EmptyState
            title="Nenhum pipeline ativo"
            text="Crie um pipeline ou desarquive um para editar as etapas."
          />
        </section>
      ) : null}

      <CreatePipelineDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(p) => select(p.id)}
      />
    </div>
  );
}

function PipelineEditor({
  pipeline: p,
  agentName,
  limit,
  planLabel,
  onArchived,
}: {
  pipeline: Pipeline;
  agentName: string | null;
  limit: number;
  planLabel: string;
  onArchived: () => void;
}) {
  const id = useId();
  const update = useUpdatePipeline();
  const [name, setName] = useState(p.name);
  const [nameError, setNameError] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);
  const hasLocks = p.stages.some((s) => s.usedByAgent);

  useEffect(() => setName(p.name), [p.name]);

  const patch = (body: Parameters<typeof update.mutate>[0], success: string, onDone?: () => void) =>
    update.mutate(body, {
      onSuccess: () => {
        toast(success);
        onDone?.();
      },
      onError: (e) => {
        if (handlePlanLimit(e)) return;
        const code = apiErrorCode(e);
        if (code === "read_only") toast.error("Este pipeline está só leitura no plano atual.");
        else if (code === "default_pipeline")
          toast.error("Escolha outro pipeline como padrão antes de arquivar este.");
        else toast.error(errorMessage(e));
      },
    });

  const rename = (e: FormEvent) => {
    e.preventDefault();
    const value = name.trim();
    if (!value) return setNameError("Dê um nome ao pipeline.");
    if (value === p.name) return;
    update.mutate(
      { id: p.id, name: value },
      {
        onSuccess: () => toast(`Pipeline renomeado para ${value}.`),
        onError: (err) => {
          if (apiErrorCode(err) === "read_only")
            setNameError("Este pipeline está só leitura no plano atual.");
          else setNameError(validationIssues(err).name ?? errorMessage(err));
        },
      },
    );
  };

  return (
    <CfgCard
      labelledBy="cfg-etapas"
      className="pedit"
      title={`Etapas · ${p.name}`}
      description={
        p.readOnly
          ? "Só leitura: dá para ver as etapas, mas não mudar."
          : hasLocks
            ? `Arraste para reordenar. Etapas com cadeado são usadas ${agentPhrase(agentName)}: você pode renomear e recolorir, não apagar.`
            : "Arraste para reordenar. A etapa inicial recebe os cards novos."
      }
    >
      {p.readOnly ? (
        <p className="notice notice--warn pedit-notice">
          <TriangleAlert aria-hidden="true" />
          <span>
            Este pipeline passou do limite do plano {planLabel}. Os cards continuam no Funil, mas
            nada muda aqui até sobrar vaga: arquive outro pipeline ou fale com o responsável pela
            conta.
          </span>
        </p>
      ) : null}

      <div className="pedit-settings">
        <form className="pedit-name" onSubmit={rename} noValidate>
          <Field label="Nome do pipeline" htmlFor={`${id}-nome`} error={nameError}>
            <Input
              id={`${id}-nome`}
              value={name}
              disabled={p.readOnly}
              aria-invalid={Boolean(nameError)}
              aria-describedby={nameError ? `${id}-nome-erro` : undefined}
              onChange={(e) => {
                setName(e.target.value);
                setNameError(null);
              }}
            />
          </Field>
          <Button type="submit" disabled={p.readOnly || update.isPending || name.trim() === p.name}>
            Renomear
          </Button>
        </form>
        <div className="pedit-toggles">
          <div className="toggle-row">
            <Switch
              id={`${id}-padrao`}
              label="Pipeline padrão"
              checked={p.isDefault}
              disabled={p.readOnly || p.isDefault || update.isPending}
              onCheckedChange={() =>
                patch({ id: p.id, isDefault: true }, `${p.name} agora é o pipeline padrão.`)
              }
            />
            <span className="toggle-text">
              <span>Pipeline padrão</span>
              <span className="muted">
                {p.isDefault
                  ? "Recebe os cards automáticos. Para trocar, ligue em outro pipeline."
                  : "Ligue para este pipeline receber os cards automáticos."}
              </span>
            </span>
          </div>
          <div className="toggle-row">
            <Switch
              id={`${id}-auto`}
              label="Criar card automaticamente em nova conversa"
              checked={p.autoCreateDeals}
              disabled={p.readOnly || update.isPending}
              onCheckedChange={(v) =>
                patch(
                  { id: p.id, autoCreateDeals: v },
                  v ? "Card automático ligado." : "Card automático desligado.",
                )
              }
            />
            <span className="toggle-text">
              <span>Criar card automaticamente em nova conversa</span>
              <span className="muted">
                {p.isDefault
                  ? "Contato novo ganha um card na etapa inicial."
                  : "Só vale enquanto este for o pipeline padrão."}
              </span>
            </span>
          </div>
        </div>
      </div>

      <StageEditor pipeline={p} limit={limit} agentName={agentName} readOnly={p.readOnly} />

      <footer className="pedit-foot">
        <Button
          variant="ghost"
          className="btn--danger"
          onClick={() => {
            if (p.isDefault)
              toast.error("Escolha outro pipeline como padrão antes de arquivar este.");
            else setArchiving(true);
          }}
        >
          <Archive aria-hidden="true" />
          Arquivar pipeline
        </Button>
      </footer>

      <Dialog open={archiving} onOpenChange={setArchiving}>
        <DialogContent
          title={`Arquivar ${p.name}?`}
          description={`Ele sai do Funil e dos filtros. ${countLabel(p.dealCount, "card fica guardado", "cards ficam guardados")} e você pode desarquivar depois.`}
        >
          <DialogFooter>
            <Button onClick={() => setArchiving(false)}>Cancelar</Button>
            <Button
              variant="danger"
              disabled={update.isPending}
              onClick={() =>
                patch(
                  { id: p.id, archivedAt: new Date().toISOString() },
                  `${p.name} foi arquivado.`,
                  () => {
                    setArchiving(false);
                    onArchived();
                  },
                )
              }
            >
              Arquivar pipeline
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </CfgCard>
  );
}

function CreatePipelineDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: (p: Pipeline) => void;
}) {
  const id = useId();
  const create = useCreatePipeline();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const close = (v: boolean) => {
    if (!v) {
      setName("");
      setError(null);
    }
    onOpenChange(v);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = name.trim();
    if (!value) return setError("Dê um nome ao pipeline.");
    create.mutate(value, {
      onSuccess: (p) => {
        toast(`Pipeline ${p.name} criado com Novo, Ganho e Perdido.`);
        close(false);
        onCreated(p);
      },
      onError: (err) => {
        if (handlePlanLimit(err)) return close(false);
        setError(validationIssues(err).name ?? errorMessage(err));
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        title="Novo pipeline"
        description="Ele começa com as etapas Novo, Ganho e Perdido. Depois você ajusta."
        initialFocus="input"
      >
        <form className="form-stack" onSubmit={submit} noValidate>
          <Field label="Nome" htmlFor={`${id}-nome`} error={error}>
            <Input
              id={`${id}-nome`}
              value={name}
              placeholder="Ex.: Pós-venda"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${id}-nome-erro` : undefined}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
            />
          </Field>
          <DialogFooter>
            <Button onClick={() => close(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={create.isPending}>
              Criar pipeline
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
