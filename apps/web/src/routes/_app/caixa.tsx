import { createFileRoute, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Inbox, MessageSquarePlus, Search, SearchX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ConversationList } from "../../components/caixa/conversation-list.tsx";
import { NewConversationDialog } from "../../components/caixa/new-conversation-dialog.tsx";
import { EmptyState, ErrorState } from "../../components/states.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { SoftText } from "../../components/ui/motion-text.tsx";
import { SkeletonLines } from "../../components/ui/reveal.tsx";
import { SlidingTabs } from "../../components/ui/tabs.tsx";
import { useSession } from "../../features/auth/api.ts";
import { useConversationCounts, useConversations } from "../../features/conversations/api.ts";
import type { ConversationFilter } from "../../features/conversations/types.ts";
import { DESKTOP, useMedia } from "../../hooks/use-media.ts";
import { useNow } from "../../hooks/use-now.ts";
import { useScrollArrows } from "../../hooks/use-scroll-arrows.ts";
import { countLabel } from "../../lib/format.ts";
import { type CaixaSearch, validateCaixaSearch } from "../../lib/search.ts";

export const Route = createFileRoute("/_app/caixa")({
  validateSearch: validateCaixaSearch,
  component: CaixaLayout,
});

const FILTER_LABEL: Record<ConversationFilter, string> = {
  todas: "Todas",
  minhas: "Minhas",
  nao_atribuidas: "Não atribuídas",
  aguardando: "Aguardando",
  resolvidas: "Resolvidas",
};
const FILTERS: ConversationFilter[] = [
  "todas",
  "minhas",
  "nao_atribuidas",
  "aguardando",
  "resolvidas",
];

const EMPTY: Record<ConversationFilter, { title: string; text: string }> = {
  todas: {
    title: "Nenhuma conversa aberta",
    text: "Quando alguém mandar mensagem, ela aparece aqui.",
  },
  minhas: {
    title: "Nada atribuído a você",
    text: "As conversas que você assumir ficam neste filtro.",
  },
  nao_atribuidas: {
    title: "Todas têm responsável",
    text: "Nenhuma conversa aberta está sem dono.",
  },
  aguardando: {
    title: "Ninguém esperando",
    text: "Nenhum contato está há mais de 15 min sem resposta da equipe.",
  },
  resolvidas: {
    title: "Nenhuma conversa resolvida",
    text: "Conversas marcadas como resolvidas ficam aqui.",
  },
};

function CaixaLayout() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as { id?: string };
  const activeId = params.id ?? null;
  const desktop = useMedia(DESKTOP);
  const session = useSession();
  const now = useNow();
  const filter = search.filter ?? "todas";
  const list = useConversations(filter, search.q ?? "");
  const counts = useConversationCounts();
  const [q, setQ] = useState(search.q ?? "");
  const tabsRef = useRef<HTMLDivElement>(null);
  const arrows = useScrollArrows(tabsRef);
  const [creating, setCreating] = useState(false);

  // a busca vai para a URL depois de uma pausa na digitação
  useEffect(() => {
    const next = q.trim() || undefined;
    if (next === search.q) return;
    const t = window.setTimeout(
      () =>
        void navigate({
          to: ".",
          search: (prev: CaixaSearch) => ({ ...prev, q: next }),
          replace: true,
        }),
      250,
    );
    return () => window.clearTimeout(t);
  }, [q, search.q, navigate]);

  const setFilter = (f: ConversationFilter) =>
    void navigate({
      to: ".",
      search: (prev: CaixaSearch) => ({ ...prev, filter: f === "todas" ? undefined : f }),
      replace: true,
    });

  const c = counts.data;
  const subtitle = c
    ? `${countLabel(c.todas, "aberta", "abertas")} · ${countLabel(c.aguardando, "aguardando resposta humana", "aguardando resposta humana")}`
    : " ";

  const header = (
    <header className="caixa-head">
      <div className="caixa-title">
        <h1 className="page-title">Conversas</h1>
        <SoftText text={subtitle} className="page-subtitle" />
      </div>
      <div className="search-field caixa-search">
        <Search aria-hidden="true" />
        <label htmlFor="caixa-busca" className="sr-only">
          Buscar por nome ou número
        </label>
        <Input
          id="caixa-busca"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar nome ou número"
          autoComplete="off"
        />
      </div>
      <Button
        variant="primary"
        onClick={() => setCreating(true)}
        aria-label="Nova conversa"
        className="caixa-new"
      >
        <MessageSquarePlus aria-hidden="true" />
        <span className="caixa-new-label">Nova conversa</span>
      </Button>
    </header>
  );

  const tabs = (
    <div className="caixa-tabs-wrap">
      {arrows.left ? (
        <button
          type="button"
          className="tabs-arrow tabs-arrow--left"
          aria-label="Ver filtros anteriores"
          onClick={() => arrows.step(-1)}
        >
          <ChevronLeft aria-hidden="true" />
        </button>
      ) : null}
      {arrows.right ? (
        <button
          type="button"
          className="tabs-arrow tabs-arrow--right"
          aria-label="Ver mais filtros"
          onClick={() => arrows.step(1)}
        >
          <ChevronRight aria-hidden="true" />
        </button>
      ) : null}
      <div className="caixa-tabs" ref={tabsRef}>
        <SlidingTabs<ConversationFilter>
          label="Filtros"
          value={filter}
          onChange={(next) => {
            setFilter(next);
            // a aba escolhida não fica escondida atrás do esmaecimento
            requestAnimationFrame(() =>
              tabsRef.current
                ?.querySelector('.t-tab[aria-selected="true"]')
                ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
            );
          }}
          items={FILTERS.map((f) => ({
            value: f,
            label: FILTER_LABEL[f],
            count: f === "resolvidas" ? null : (c?.[f] ?? null),
          }))}
        />
      </div>
    </div>
  );

  const body = list.isLoading ? (
    <div style={{ padding: 16 }}>
      <SkeletonLines rows={8} height={40} />
    </div>
  ) : list.isError ? (
    <ErrorState error={list.error} onRetry={() => list.refetch()} />
  ) : list.data?.length ? (
    <ConversationList
      items={list.data}
      activeId={activeId}
      search={search}
      meId={session.user.id}
      now={now}
    />
  ) : search.q ? (
    <EmptyState
      icon={SearchX}
      title="Nada encontrado"
      text={`Nenhuma conversa com “${search.q}”.`}
    />
  ) : (
    <EmptyState icon={Inbox} title={EMPTY[filter].title} text={EMPTY[filter].text} />
  );

  const page = activeId ? "2" : "1";
  return (
    <div className="caixa" data-page={page}>
      {desktop ? header : null}
      <div className="caixa-body t-page-slide" data-page={page}>
        <section
          className="caixa-list t-page"
          data-page-id="1"
          aria-label="Lista de conversas"
          inert={!desktop && page === "2"}
        >
          {desktop ? null : header}
          {tabs}
          <div className="caixa-scroll">{body}</div>
        </section>
        <section className="caixa-detail t-page" data-page-id="2" inert={!desktop && page === "1"}>
          <Outlet />
        </section>
      </div>
      <NewConversationDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
