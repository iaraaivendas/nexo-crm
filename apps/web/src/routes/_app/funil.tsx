import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ChevronDown,
  Columns3,
  Lock,
  Plus,
  Search,
  SearchX,
  Settings2,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Board } from "../../components/funil/board.tsx";
import { FunilFilters } from "../../components/funil/filters.tsx";
import type { MoveTarget } from "../../components/funil/move-deal-menu.tsx";
import { NewDealDialog } from "../../components/funil/new-deal-dialog.tsx";
import { handlePlanLimit } from "../../components/plan-limit-dialog.tsx";
import { EmptyState, ErrorState, errorMessage } from "../../components/states.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { Input } from "../../components/ui/input.tsx";
import { SoftText } from "../../components/ui/motion-text.tsx";
import { toast } from "../../components/ui/toast.tsx";
import { useSession } from "../../features/auth/api.ts";
import { useDeals, useUpdateDeal } from "../../features/deals/api.ts";
import type { Deal, DealFilters } from "../../features/deals/types.ts";
import { useMembers } from "../../features/members/api.ts";
import { usePipelines } from "../../features/pipelines/api.ts";
import type { Pipeline } from "../../features/pipelines/types.ts";
import { rangeToApi } from "../../lib/dates.ts";
import { countLabel, formatMoney } from "../../lib/format.ts";
import { type FunilSearch, validateFunilSearch } from "../../lib/search.ts";

export const Route = createFileRoute("/_app/funil")({
  validateSearch: validateFunilSearch,
  component: FunilPage,
});

function PipelinePicker({
  pipelines,
  current,
  isAdmin,
  onPick,
}: {
  pipelines: Pipeline[];
  current: Pipeline;
  isAdmin: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="funil-picker" aria-label={`Funil: ${current.name}. Trocar funil`}>
          <span className="ellipsis funil-picker-name">{current.name}</span>
          {current.usedByAgent ? (
            <span className="chip chip-ana funil-picker-ai">
              <Sparkles aria-hidden="true" />
              movido pela IA
            </span>
          ) : null}
          <ChevronDown aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent label="Funis">
        <DropdownMenuLabel>Funis</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={current.id} onValueChange={onPick}>
          {pipelines.map((p) => (
            <DropdownMenuRadioItem key={p.id} value={p.id}>
              {p.name}
              {p.readOnly ? <span className="muted"> · só leitura</span> : null}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {isAdmin ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/configuracoes/funis">
                <Settings2 aria-hidden="true" />
                Configurar funis
              </Link>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BoardSkeleton() {
  return (
    <div className="kboard" aria-busy="true">
      <span className="sr-only" role="status">
        Carregando cards…
      </span>
      {[3, 4, 2, 3, 2].map((n, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: esqueleto estático
        <div key={i} className="kcol t-skel-skeleton is-pulsing" style={{ position: "static" }}>
          <div className="kcol-stage">
            <div className="kcol-head">
              <span className="sk" style={{ width: "55%", height: 14 }} />
            </div>
            <div className="kcol-list">
              {Array.from({ length: n }, (_, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: esqueleto estático
                <span key={j} className="sk kcard-skel" />
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function FunilPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const session = useSession();
  const pipelines = usePipelines();
  const members = useMembers();
  const qc = useQueryClient();
  const update = useUpdateDeal();
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState(search.q ?? "");

  const setSearch = (next: Partial<FunilSearch>) =>
    void navigate({ search: (prev: FunilSearch) => ({ ...prev, ...next }), replace: true });

  // a busca vai para a URL depois de uma pausa na digitação
  useEffect(() => {
    const next = q.trim() || undefined;
    if (next === search.q) return;
    const t = window.setTimeout(
      () => void navigate({ search: (prev: FunilSearch) => ({ ...prev, q: next }), replace: true }),
      250,
    );
    return () => window.clearTimeout(t);
  }, [q, search.q, navigate]);

  const active = useMemo(
    () => (pipelines.data ?? []).filter((p) => !p.archivedAt),
    [pipelines.data],
  );
  const pipeline =
    active.find((p) => p.id === search.pipelineId) ?? active.find((p) => p.isDefault) ?? active[0];
  const stageId = pipeline?.stages.some((s) => s.id === search.stageId)
    ? search.stageId
    : undefined;

  const filters: DealFilters | null = pipeline
    ? {
        pipelineId: pipeline.id,
        assignedTo: search.assignedTo,
        tag: search.tag,
        stageId,
        q: search.q,
        ...(search.from && search.to ? rangeToApi(search.from, search.to) : {}),
      }
    : null;
  const deals = useDeals(filters);
  // sem filtros: fonte das tags do filtro (mesma consulta quando nenhum filtro está ligado)
  const all = useDeals(pipeline ? { pipelineId: pipeline.id } : null);
  const tags = useMemo(
    () => [...new Set((all.data ?? []).flatMap((d) => d.tags))].sort((a, b) => a.localeCompare(b)),
    [all.data],
  );

  const readOnly = Boolean(pipeline?.readOnly);
  const list = deals.data ?? [];
  const inHandoff = list.filter((d) => d.handoff?.active).length;
  const total = list.reduce((acc, d) => acc + (d.value ?? 0), 0);
  const filtered = Boolean(search.assignedTo || search.tag || stageId || search.q || search.from);

  const move = (deal: Deal, to: MoveTarget, via: "drag" | "menu") => {
    if (!filters || !pipeline) return;
    const key = ["deals", filters];
    const prev = qc.getQueryData<Deal[]>(key);
    const leaving = Boolean(to.pipelineId && to.pipelineId !== deal.pipelineId);
    void qc.cancelQueries({ queryKey: key });
    qc.setQueryData<Deal[]>(key, (cur) =>
      cur?.flatMap((d) =>
        d.id !== deal.id
          ? [d]
          : leaving
            ? []
            : [{ ...d, stageId: to.stageId, enteredStageAt: new Date().toISOString() }],
      ),
    );
    const target = leaving ? active.find((p) => p.id === to.pipelineId) : pipeline;
    const stageName = target?.stages.find((s) => s.id === to.stageId)?.name ?? "";
    update.mutate(
      { id: deal.id, stageId: to.stageId, pipelineId: leaving ? to.pipelineId : undefined },
      {
        onSuccess: () => {
          if (leaving) toast(`${deal.contact.name} foi para ${target?.name} › ${stageName}.`);
          else if (via === "menu") toast(`${deal.contact.name} foi para ${stageName}.`);
        },
        onError: (e) => {
          qc.setQueryData(key, prev);
          if (!handlePlanLimit(e)) toast.error(`O card não mudou de etapa. ${errorMessage(e)}`);
        },
      },
    );
  };

  const subtitle = deals.data
    ? [
        countLabel(list.length, "card", "cards"),
        inHandoff ? `${inHandoff} em handoff` : null,
        total ? formatMoney(total) : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : " ";

  let body: React.ReactNode;
  if (pipelines.isLoading) body = <BoardSkeleton />;
  else if (pipelines.isError)
    body = <ErrorState error={pipelines.error} onRetry={() => void pipelines.refetch()} />;
  else if (!pipeline)
    body = (
      <EmptyState
        icon={Columns3}
        title="Nenhum funil ainda"
        text={
          session.isAdmin
            ? "Crie o primeiro funil e as etapas em Configurações."
            : "Peça para o admin criar o primeiro funil."
        }
        action={
          session.isAdmin ? (
            <Button asChild variant="primary">
              <Link to="/configuracoes/funis">Criar funil</Link>
            </Button>
          ) : null
        }
      />
    );
  else if (deals.isError)
    body = <ErrorState error={deals.error} onRetry={() => void deals.refetch()} />;
  else if (deals.isLoading) body = <BoardSkeleton />;
  else if (!list.length && filtered)
    body = (
      <EmptyState
        icon={SearchX}
        title="Nenhum card com esses filtros"
        text="Tire algum filtro ou busque por outro nome."
        action={
          <Button
            onClick={() => {
              setQ("");
              setSearch({
                assignedTo: undefined,
                tag: undefined,
                stageId: undefined,
                q: undefined,
                from: undefined,
                to: undefined,
              });
            }}
          >
            Limpar filtros
          </Button>
        }
      />
    );
  else
    body = (
      <Board
        pipeline={pipeline}
        pipelines={active}
        deals={list}
        readOnly={readOnly}
        onlyStageId={stageId}
        onMove={move}
      />
    );

  return (
    <div className="funil">
      <header className="funil-head">
        <div className="funil-title">
          <h1 className="page-title">Funil</h1>
          {pipeline ? (
            <PipelinePicker
              pipelines={active}
              current={pipeline}
              isAdmin={session.isAdmin}
              onPick={(id) => setSearch({ pipelineId: id, stageId: undefined })}
            />
          ) : null}
          <SoftText text={subtitle} className="funil-count muted num" />
        </div>
        <div className="search-field funil-search">
          <Search aria-hidden="true" />
          <label htmlFor="funil-busca" className="sr-only">
            Buscar card por nome ou número
          </label>
          <Input
            id="funil-busca"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar card"
            autoComplete="off"
          />
        </div>
        <Button
          variant="primary"
          className="funil-new"
          onClick={() => setCreating(true)}
          disabled={!pipeline || readOnly}
          aria-label="Novo card"
        >
          <Plus aria-hidden="true" />
          <span className="funil-new-label">Novo card</span>
        </Button>
      </header>

      {pipeline ? (
        <FunilFilters
          search={{ ...search, stageId }}
          onChange={setSearch}
          pipeline={pipeline}
          members={members.data ?? []}
          tags={tags}
          meId={session.user.id}
        />
      ) : null}

      {readOnly ? (
        <div className="kboard-notice" role="note">
          <Lock aria-hidden="true" />
          <span>
            Este funil passou do limite do plano e está só para leitura: dá para ver os cards, mas
            não mover nem criar. Peça ao responsável pela sua conta para mudar o plano.
          </span>
        </div>
      ) : null}

      <div className="kboard-scroll">{body}</div>

      {pipeline ? (
        <NewDealDialog open={creating} onOpenChange={setCreating} pipeline={pipeline} />
      ) : null}
    </div>
  );
}
