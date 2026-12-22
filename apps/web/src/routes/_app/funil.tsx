import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Columns3 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  type PipefyPatch,
  phoneToE164,
  toDealPatch,
  toPipefyDeal,
  toPipefyHistory,
  toPipefyMembers,
  toPipefyPipeline,
  undoPatch,
} from "../../components/pipefy/adapter.ts";
import { Board } from "../../components/pipefy/board.tsx";
import { CreateDealForm } from "../../components/pipefy/create-deal-form.tsx";
import type { CreateDealData } from "../../components/pipefy/create-deal-schema.ts";
import { type ContactEdit, DealModal } from "../../components/pipefy/deal-modal.tsx";
import { filterDeals } from "../../components/pipefy/funil-state.ts";
import { FilterButton, PipelineSwitcher } from "../../components/pipefy/funil-toolbar.tsx";
import {
  IconInfo,
  IconKanban,
  IconList,
  IconPlus,
  IconSearch,
  IconSparkles,
  IconX,
} from "../../components/pipefy/icons.tsx";
import { ListView } from "../../components/pipefy/list-view.tsx";
import type { Deal, DealFilters as ViewFilters } from "../../components/pipefy/types.ts";
import { handlePlanLimit } from "../../components/plan-limit-dialog.tsx";
import { EmptyState, ErrorState, errorMessage } from "../../components/states.tsx";
import { Button } from "../../components/ui/button.tsx";
import { toast } from "../../components/ui/toast.tsx";
import { useLocations } from "../../features/agenda/api.ts";
import { useAgents } from "../../features/agents/api.ts";
import { useSession } from "../../features/auth/api.ts";
import { useCreateContact, useTimeline, useUpdateContact } from "../../features/contacts/api.ts";
import { useCreateDeal, useDeals, useUpdateDeal } from "../../features/deals/api.ts";
import {
  canClaimDeal,
  canEditDeal,
  DEAL_LOCK_HINT,
  viewerOf,
} from "../../features/deals/permissions.ts";
import type { DealFilters, Deal as RealDeal } from "../../features/deals/types.ts";
import { useMembers } from "../../features/members/api.ts";
import { usePipelines } from "../../features/pipelines/api.ts";
import { apiErrorCode, isApiError } from "../../lib/api.ts";
import { rangeToApi } from "../../lib/dates.ts";
import { type FunilSearch, validateFunilSearch } from "../../lib/search.ts";

export const Route = createFileRoute("/_app/funil")({
  validateSearch: validateFunilSearch,
  component: FunilPage,
});

function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** Colunas pulsando enquanto os cards chegam (mesmo tamanho das colunas do quadro). */
function BoardSkeleton() {
  return (
    <div className="min-h-0 flex-1 overflow-hidden" aria-busy="true">
      <span className="sr-only" role="status">
        Carregando cards…
      </span>
      <div className="flex h-full gap-2 px-6 pt-4">
        {[3, 4, 2, 3].map((n, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: esqueleto estático
          <div key={i} className="flex w-[280px] shrink-0 flex-col gap-2">
            <div className="h-10 animate-pulse rounded border border-line bg-white" />
            <div className="flex flex-1 flex-col gap-2 rounded bg-paper p-3">
              {Array.from({ length: n }, (_, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: esqueleto estático
                <div key={j} className="h-28 animate-pulse rounded bg-white" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function FunilPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const session = useSession();
  const viewer = viewerOf(session);
  const pipelines = usePipelines();
  const members = useMembers();
  const agents = useAgents(session.isAdmin);
  const locations = useLocations();
  const qc = useQueryClient();
  const update = useUpdateDeal();
  const createDeal = useCreateDeal();
  const createContact = useCreateContact();
  const updateContact = useUpdateContact();
  const [creatingIn, setCreatingIn] = useState<string | null>(null);
  const [query, setQuery] = useState(search.q ?? "");
  const now = useNow();

  const setSearch = (next: Partial<FunilSearch>) =>
    void navigate({ search: (prev: FunilSearch) => ({ ...prev, ...next }), replace: true });

  // a busca vai para a URL depois de uma pausa na digitação
  useEffect(() => {
    const next = query.trim() || undefined;
    if (next === search.q) return;
    const t = window.setTimeout(
      () => void navigate({ search: (prev: FunilSearch) => ({ ...prev, q: next }), replace: true }),
      250,
    );
    return () => window.clearTimeout(t);
  }, [query, search.q, navigate]);

  const active = useMemo(
    () => (pipelines.data ?? []).filter((p) => !p.archivedAt),
    [pipelines.data],
  );
  const real =
    active.find((p) => p.id === search.pipelineId) ?? active.find((p) => p.isDefault) ?? active[0];
  const stageId = real?.stages.some((s) => s.id === search.stageId) ? search.stageId : undefined;
  const readOnly = Boolean(real?.readOnly);

  const agentName = (id: string) => agents.data?.find((a) => a.pipeline.id === id)?.name ?? "A IA";
  const views = active.map((p) => toPipefyPipeline(p, agentName(p.id)));
  const pipeline = views.find((p) => p.id === real?.id);
  const memberList = useMemo(() => toPipefyMembers(members.data ?? []), [members.data]);
  const unidades = useMemo(() => (locations.data ?? []).map((l) => l.name), [locations.data]);

  // etapa e período vêm da URL (links do painel); busca, responsável e etiqueta filtram aqui
  const apiFilters: DealFilters | null = real
    ? {
        pipelineId: real.id,
        stageId,
        ...(search.from && search.to ? rangeToApi(search.from, search.to) : {}),
      }
    : null;
  const deals = useDeals(apiFilters);
  const realById = useMemo(() => new Map((deals.data ?? []).map((d) => [d.id, d])), [deals.data]);
  const all = useMemo(() => (deals.data ?? []).map((d) => toPipefyDeal(d)), [deals.data]);
  const tags = useMemo(() => [...new Set(all.flatMap((d) => d.tags))].sort(), [all]);

  const assignedTo =
    search.assignedTo === "me"
      ? session.user.id
      : search.assignedTo === "none"
        ? null
        : search.assignedTo;
  const viewFilters: ViewFilters = {
    query: search.q ?? "",
    assignedTo: assignedTo ?? null,
    tag: search.tag ?? null,
  };
  const base = search.assignedTo === "none" ? all.filter((d) => !d.assignedTo) : all;
  const visible = pipeline ? filterDeals(base, pipeline, viewFilters) : [];
  // vindo dos Relatórios (?stageId=): o quadro mostra só aquela fase, com a pílula para voltar
  const stageFilter = stageId ? pipeline?.stages.find((s) => s.id === stageId) : undefined;

  // card aberto: dados da lista + histórico do contato
  const openReal = search.card ? realById.get(search.card) : undefined;
  const timeline = useTimeline(openReal?.contact.id ?? null);
  const openDeal: Deal | null =
    openReal && pipeline
      ? toPipefyDeal(openReal, toPipefyHistory(timeline.data ?? [], pipeline))
      : null;

  const blockReadOnly = () => {
    toast.error("Este funil está só para leitura: passou do limite do plano.");
  };

  const move = (dealId: string, toStage: string) => {
    const deal = realById.get(dealId);
    if (!deal || !apiFilters || deal.stageId === toStage) return;
    if (readOnly) return blockReadOnly();
    if (!canEditDeal(viewer, deal.assignedTo?.id)) return void toast.error(DEAL_LOCK_HINT);
    const key = ["deals", apiFilters];
    const prev = qc.getQueryData<RealDeal[]>(key);
    void qc.cancelQueries({ queryKey: key });
    qc.setQueryData<RealDeal[]>(key, (cur) =>
      cur?.map((d) =>
        d.id === dealId ? { ...d, stageId: toStage, enteredStageAt: new Date().toISOString() } : d,
      ),
    );
    update.mutate(
      { id: dealId, stageId: toStage },
      {
        onError: (e) => {
          qc.setQueryData(key, prev);
          if (!handlePlanLimit(e)) toast.error(`O card não mudou de fase. ${errorMessage(e)}`);
        },
      },
    );
  };

  // salva sozinho e oferece "Desfazer" por 5 s; desfazer não oferece desfazer de novo
  const save = (deal: Deal, patch: PipefyPatch, undoing = false) => {
    if (readOnly) return blockReadOnly();
    const body = toDealPatch(patch);
    if (!Object.keys(body).length) return;
    const back = undoPatch(deal, patch);
    update.mutate(
      { id: deal.id, ...body },
      {
        onSuccess: () => {
          if (undoing) toast("Alteração desfeita");
          else toast.undo("Salvo", () => save(deal, back, true));
        },
        onError: (e) => {
          if (!handlePlanLimit(e)) toast.error(`O card não foi salvo. ${errorMessage(e)}`);
        },
      },
    );
  };

  // nome e telefone moram no contato; o card mostra o que o contato tem
  const saveContact = (deal: Deal, patch: ContactEdit, undoing = false) => {
    if (readOnly) return blockReadOnly();
    if (!deal.contactId) return;
    const back: ContactEdit = {};
    if (patch.name !== undefined) back.name = deal.contactName;
    if (patch.phone !== undefined) back.phone = phoneToE164(deal.phone);
    updateContact.mutate(
      { id: deal.contactId, ...patch },
      {
        onSuccess: () => {
          void qc.invalidateQueries({ queryKey: ["deals"] });
          if (undoing) toast("Alteração desfeita");
          else toast.undo("Salvo", () => saveContact(deal, back, true));
        },
        onError: (e) => toast.error(`O contato não foi salvo. ${errorMessage(e)}`),
      },
    );
  };

  const create = async (data: CreateDealData) => {
    if (!real) return;
    if (readOnly) return blockReadOnly();
    try {
      let contactId: string;
      try {
        const c = await createContact.mutateAsync({
          name: data.contactName,
          phone: phoneToE164(data.phone),
        });
        contactId = c.id;
      } catch (e) {
        // telefone já cadastrado: o card vai para o contato que já existe
        const existing =
          isApiError(e) && e.status === 409 && apiErrorCode(e) === "duplicate"
            ? (e.body as { existingId?: string }).existingId
            : undefined;
        if (!existing) throw e;
        contactId = existing;
      }
      const deal = await createDeal.mutateAsync({
        pipelineId: real.id,
        stageId: data.stageId,
        contactId,
        title: data.title,
        value: data.value,
        assignedTo: data.assignedTo,
      });
      const fields = {
        ...(data.procedimento ? { procedimento: data.procedimento } : {}),
        ...(data.observacoes ? { observacoes: data.observacoes } : {}),
      };
      if (Object.keys(fields).length) await update.mutateAsync({ id: deal.id, fields });
      const stageName = pipeline?.stages.find((s) => s.id === data.stageId)?.name ?? "";
      toast(`Card de ${data.contactName} criado em ${stageName}.`);
      setCreatingIn(null);
    } catch (e) {
      if (!handlePlanLimit(e)) toast.error(`O card não foi criado. ${errorMessage(e)}`);
    }
  };

  const initialStageId =
    pipeline?.stages.find((s) => s.isInitial)?.id ?? pipeline?.stages[0]?.id ?? "";

  if (pipelines.isLoading) return <BoardSkeleton />;
  if (pipelines.isError)
    return <ErrorState error={pipelines.error} onRetry={() => void pipelines.refetch()} />;
  if (!real || !pipeline)
    return (
      <EmptyState
        icon={Columns3}
        title="Nenhum funil ainda"
        text={
          session.isAdmin
            ? "Crie o primeiro funil e as fases em Configurações."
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

  const view = search.view === "lista" ? "lista" : "kanban";
  const boardPipeline = stageFilter ? { ...pipeline, stages: [stageFilter] } : pipeline;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white">
      {/* Cabeçalho do pipe: tile + nome (seletor) + info; pílulas */}
      <div className="shrink-0 px-6 pt-4">
        <div className="flex items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded bg-[color-mix(in_srgb,var(--color-primary)_12%,white)] text-primary">
            <IconKanban size={18} />
          </span>
          <PipelineSwitcher
            pipelines={views}
            currentId={pipeline.id}
            onChange={(id) => setSearch({ pipelineId: id, stageId: undefined, card: undefined })}
          />
          <span
            className="shrink-0 text-ink-2"
            title="Arraste os cards entre as fases ou abra um card para movê-lo"
          >
            <IconInfo size={18} />
          </span>
        </div>
        <div className="mt-3 flex items-center gap-1 overflow-x-auto">
          <span className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-line-2 px-3 text-[13px] font-medium text-ink">
            <IconKanban size={16} />
            Funil
          </span>
          {pipeline.agentName && (
            <span
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ana"
              title="Agente de IA ligado a este funil pela API"
            >
              <IconSparkles size={16} />
              {pipeline.agentName} move os cards
              <span className="size-1.5 rounded-full bg-ana" />
            </span>
          )}
        </div>
      </div>

      {/* Abas de visão + busca e filtro */}
      {/* No celular a busca e o filtro sobem para uma linha própria, acima das abas,
          para não cortar o Filtrar; do md em diante a linha é a do Pipefy. */}
      <div className="mx-6 mt-2 flex shrink-0 flex-wrap items-center gap-x-3 border-b border-line-2 md:flex-nowrap">
        <div role="tablist" aria-label="Visões do funil" className="flex">
          {(
            [
              ["kanban", "Kanban", <IconKanban key="k" size={16} />],
              ["lista", "Lista", <IconList key="l" size={16} />],
            ] as const
          ).map(([key, label, icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => setSearch({ view: key === "lista" ? "lista" : undefined })}
              className={`relative flex h-12 items-center gap-1.5 px-4 text-[13px] font-medium transition-colors ${view === key ? "text-ink after:absolute after:inset-x-2 after:bottom-[-1px] after:h-0.5 after:rounded-full after:bg-primary" : "text-ink-2 hover:text-ink"}`}
            >
              <span className={view === key ? "text-primary" : ""}>{icon}</span>
              {label}
            </button>
          ))}
        </div>
        <div className="order-first flex w-full items-center gap-2 pb-1 md:order-none md:ml-auto md:w-auto md:shrink-0 md:pb-0">
          {stageFilter ? (
            <button
              type="button"
              aria-label={`Tirar filtro de fase ${stageFilter.name}`}
              onClick={() => setSearch({ stageId: undefined })}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-primary/40 bg-[color-mix(in_srgb,var(--color-primary)_8%,white)] px-3 text-[13px] font-medium text-primary"
            >
              Fase: {stageFilter.name}
              <IconX size={14} />
            </button>
          ) : null}
          <label className="relative flex flex-1 items-center md:flex-none">
            <span className="sr-only">Procurar cards</span>
            <IconSearch size={16} className="pointer-events-none absolute left-3 text-ink-2" />
            <input
              type="search"
              placeholder="Procurar cards"
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
              className="h-8 w-full rounded-full border border-line bg-white pr-3 pl-9 text-[13px] outline-none placeholder:text-ink-3 focus:border-primary focus:ring-2 focus:ring-primary/15 md:w-56"
            />
          </label>
          <FilterButton
            filters={viewFilters}
            members={memberList}
            tags={tags}
            onChange={(f) =>
              setSearch({
                ...("assignedTo" in f ? { assignedTo: f.assignedTo ?? undefined } : {}),
                ...("tag" in f ? { tag: f.tag ?? undefined } : {}),
              })
            }
          />
        </div>
      </div>

      {readOnly ? (
        <p
          role="note"
          className="mx-6 mt-3 rounded border border-warn-bg bg-warn-bg px-3 py-2 text-[13px] text-warn"
        >
          Este funil passou do limite do plano e está só para leitura: dá para ver os cards, mas não
          mover nem criar. Peça ao responsável pela sua conta para mudar o plano.
        </p>
      ) : null}

      {deals.isError ? (
        <ErrorState error={deals.error} onRetry={() => void deals.refetch()} />
      ) : deals.isLoading ? (
        <BoardSkeleton />
      ) : view === "kanban" ? (
        <Board
          pipeline={boardPipeline}
          deals={visible}
          members={memberList}
          now={now}
          onOpen={(id) => setSearch({ card: id })}
          onCreate={(id) => (readOnly ? blockReadOnly() : setCreatingIn(id))}
          onMove={move}
        />
      ) : (
        <ListView
          pipeline={boardPipeline}
          deals={visible}
          members={memberList}
          now={now}
          onOpen={(id) => setSearch({ card: id })}
        />
      )}

      {!openDeal && !creatingIn && !readOnly && (
        <button
          type="button"
          onClick={() => setCreatingIn(initialStageId)}
          className="fixed bottom-20 left-6 z-30 flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-[13px] font-medium text-white shadow-[0_6px_16px_rgba(14,110,99,0.32)] transition-colors hover:bg-primary-hover md:bottom-6 md:left-8"
        >
          <IconPlus size={18} />
          Criar novo card
        </button>
      )}

      {openDeal && (
        <DealModal
          deal={openDeal}
          pipeline={pipeline}
          members={memberList}
          unidades={unidades}
          onClose={() => setSearch({ card: undefined })}
          onMove={(toStage) => move(openDeal.id, toStage)}
          onUpdate={(patch) => save(openDeal, patch)}
          onUpdateContact={(patch) => saveContact(openDeal, patch)}
          lock={
            canEditDeal(viewer, openDeal.assignedTo)
              ? null
              : {
                  hint: DEAL_LOCK_HINT,
                  onClaim:
                    viewer && canClaimDeal(viewer, openDeal.assignedTo)
                      ? () => save(openDeal, { assignedTo: viewer.id })
                      : undefined,
                }
          }
        />
      )}

      {creatingIn && (
        <CreateDealForm
          pipeline={pipeline}
          members={memberList}
          initialStageId={creatingIn}
          onCancel={() => setCreatingIn(null)}
          onCreate={(data) => void create(data)}
        />
      )}
    </div>
  );
}
