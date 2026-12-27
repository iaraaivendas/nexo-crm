import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowLeft,
  Bot,
  CheckCircle2,
  ChevronDown,
  Hand,
  MessageSquareDashed,
  MoreVertical,
  PanelRight,
  RotateCcw,
} from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "../../components/avatar.tsx";
import {
  AgentLinkedBanner,
  HandbackNotice,
  PausedBanner,
  TakeOverButton,
} from "../../components/caixa/ai-takeover.tsx";
import { Composer } from "../../components/caixa/composer.tsx";
import { conversationTone } from "../../components/caixa/conversation-list.tsx";
import { MessageBubble } from "../../components/caixa/message-bubble.tsx";
import { SidePanel } from "../../components/caixa/side-panel.tsx";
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
import { Shimmer } from "../../components/ui/motion-text.tsx";
import { SkeletonLines } from "../../components/ui/reveal.tsx";
import { Sheet } from "../../components/ui/sheet.tsx";
import { SlidingTabs, type TabItem } from "../../components/ui/tabs.tsx";
import { toast } from "../../components/ui/toast.tsx";
import { Tooltip } from "../../components/ui/tooltip.tsx";
import { useSession } from "../../features/auth/api.ts";
import {
  useConversation,
  useMarkReadWhenSeen,
  useMessages,
  useRetryMessage,
  useUpdateConversation,
} from "../../features/conversations/api.ts";
import type { ConversationDetail, Handoff, Message } from "../../features/conversations/types.ts";
import { useMembers } from "../../features/members/api.ts";
import { DESKTOP, useMedia } from "../../hooks/use-media.ts";
import { isApiError } from "../../lib/api.ts";
import { dayKey, firstName, formatLongDay, formatPhone, formatTime } from "../../lib/format.ts";
import { prefersReducedMotion } from "../../lib/motion.ts";
import type { CaixaSearch } from "../../lib/search.ts";

export const Route = createFileRoute("/_app/caixa/$id")({
  component: ConversationPage,
});

/** A partir desta largura o painel lateral fica aberto ao lado; abaixo, abre por cima. */
const PANEL_INLINE = "(min-width: 1360px)";

type MobileTab = "conversa" | "ficha";
const MOBILE_TABS: TabItem<MobileTab>[] = [
  { value: "conversa", label: "Conversa" },
  { value: "ficha", label: "Ficha" },
];

function ConversationPage() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const conv = useConversation(id);
  const inlinePanel = useMedia(PANEL_INLINE);
  const desktop = useMedia(DESKTOP);
  const [panelOpen, setPanelOpen] = useState(false);
  // A aba vale para a conversa em que foi escolhida; outra conversa abre em "Conversa".
  const [mobileTab, setMobileTab] = useState<{ id: string; tab: MobileTab }>({
    id,
    tab: "conversa",
  });
  const unread = conv.data?.unread ?? 0;

  // abrir a conversa zera o contador; mensagens que chegam com ela aberta também, quando
  // alguém está olhando
  useMarkReadWhenSeen(id, unread);

  if (conv.isError && !conv.data) {
    const notFound = isApiError(conv.error) && conv.error.status === 404;
    return (
      <div className="conv-view">
        <section className="conv-pane">
          <BackBar search={search} />
          {notFound ? (
            <EmptyState
              icon={MessageSquareDashed}
              title="Conversa não encontrada"
              text="Ela pode ter sido apagada ou ser de outra organização."
              className="conv-empty"
            />
          ) : (
            <ErrorState error={conv.error} onRetry={() => conv.refetch()} />
          )}
        </section>
      </div>
    );
  }
  if (!conv.data) {
    return (
      <div className="conv-view">
        <section className="conv-pane" aria-busy="true">
          <div className="conv-head">
            <span className="sk" style={{ width: 40, height: 40, borderRadius: "50%" }} />
            <span className="sk" style={{ width: 160, height: 16 }} />
          </div>
          <div className="thread" style={{ padding: 24 }}>
            <SkeletonLines rows={6} height={28} />
          </div>
        </section>
      </div>
    );
  }

  const c = conv.data;
  const chat = (
    <>
      {c.aiHandling ? (
        <div className="ai-banner" role="status">
          <Bot aria-hidden="true" />
          <span>
            <Shimmer text="Ana está atendendo." className="ai-banner-title" />
            {c.deal ? <span> Etapa: {c.deal.stageName}</span> : null}
          </span>
          <TakeOverButton conversation={c} />
        </div>
      ) : null}
      {!c.aiHandling && !c.aiPaused && c.agentLinked ? (
        <AgentLinkedBanner conversation={c} />
      ) : null}
      {c.aiPaused && !c.aiHandling ? <PausedBanner conversation={c} /> : null}
      <HandbackNotice conversation={c} />
      <MessageThread key={c.id} conversation={c} />
      <Composer conversation={c} />
    </>
  );

  // Celular e tablet (decisão 3): abas Conversa | Ficha no lugar do painel por cima.
  if (!desktop) {
    const tab = mobileTab.id === c.id ? mobileTab.tab : "conversa";
    const panel = (value: MobileTab, className: string, children: ReactNode) => (
      <div
        role="tabpanel"
        id={`conv-abas-panel-${value}`}
        aria-labelledby={`conv-abas-tab-${value}`}
        className={className}
        hidden={tab !== value}
      >
        {children}
      </div>
    );
    return (
      <div className="conv-view">
        <section className="conv-pane" aria-label={`Conversa com ${c.contact.name}`}>
          <ConversationHeader conversation={c} search={search} />
          <SlidingTabs
            label="Conversa e ficha"
            idBase="conv-abas"
            className="conv-tabs"
            items={MOBILE_TABS}
            value={tab}
            onChange={(next) => setMobileTab({ id: c.id, tab: next })}
          />
          {panel("conversa", "conv-tabpanel", chat)}
          {panel("ficha", "conv-tabpanel conv-tabpanel--ficha", <SidePanel conversation={c} />)}
        </section>
      </div>
    );
  }

  return (
    <div className="conv-view">
      <section className="conv-pane" aria-label={`Conversa com ${c.contact.name}`}>
        <ConversationHeader
          conversation={c}
          search={search}
          onOpenPanel={inlinePanel ? undefined : () => setPanelOpen(true)}
        />
        {chat}
      </section>
      {inlinePanel ? (
        <aside className="conv-aside" aria-label="Contato e card">
          <SidePanel conversation={c} />
        </aside>
      ) : (
        <Sheet open={panelOpen} onOpenChange={setPanelOpen} title="Contato e card">
          <SidePanel conversation={c} />
        </Sheet>
      )}
    </div>
  );
}

function BackBar({ search }: { search: CaixaSearch }) {
  const desktop = useMedia(DESKTOP);
  if (desktop) return null;
  return (
    <div className="conv-head">
      <Button asChild variant="ghost" size="icon">
        <Link to="/caixa" search={search} aria-label="Voltar para a lista">
          <ArrowLeft aria-hidden="true" />
        </Link>
      </Button>
    </div>
  );
}

function ConversationHeader({
  conversation: c,
  search,
  onOpenPanel,
}: {
  conversation: ConversationDetail;
  search: CaixaSearch;
  onOpenPanel?: () => void;
}) {
  const desktop = useMedia(DESKTOP);
  const compact = useMedia("(max-width: 639.98px)");
  const session = useSession();
  const members = useMembers();
  const update = useUpdateConversation(c.id);
  const meId = session.user.id;
  const team = (members.data ?? []).filter((m) => m.active || m.userId === c.assignedTo?.id);
  const resolved = c.status === "resolvida";

  const assign = (userId: string) =>
    update.mutate(
      { assignedTo: userId || null },
      {
        onSuccess: (r) =>
          toast(
            r.assignedTo
              ? `Atribuída a ${r.assignedTo.id === meId ? "você" : firstName(r.assignedTo.name)}`
              : "Conversa sem responsável",
          ),
        onError: (e) => toast.error(errorMessage(e)),
      },
    );
  const toggleStatus = () =>
    update.mutate(
      { status: resolved ? "aberta" : "resolvida" },
      {
        onSuccess: () => toast(resolved ? "Conversa reaberta" : "Conversa resolvida"),
        onError: (e) => toast.error(errorMessage(e)),
      },
    );

  const assignItems = (
    <DropdownMenuRadioGroup value={c.assignedTo?.id ?? ""} onValueChange={assign}>
      <DropdownMenuRadioItem value="">Ninguém</DropdownMenuRadioItem>
      {team.map((m) => (
        <DropdownMenuRadioItem key={m.userId} value={m.userId}>
          {m.userId === meId ? `Você (${firstName(m.name)})` : m.name}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );

  return (
    <header className="conv-head">
      {desktop ? null : (
        <Button asChild variant="ghost" size="icon">
          <Link to="/caixa" search={search} aria-label="Voltar para a lista">
            <ArrowLeft aria-hidden="true" />
          </Link>
        </Button>
      )}
      <Avatar name={c.contact.name} tone={conversationTone(c)} size={40} />
      <div className="conv-head-main">
        <div className="conv-head-title">
          <h2 className="conv-head-name ellipsis">{c.contact.name}</h2>
          {c.handoff?.active ? (
            <span className="chip chip-hand conv-head-chip">
              <Hand aria-hidden="true" />
              {c.handoff.to ? `Passou para ${c.handoff.to}` : "Passou o bastão"}
              {c.handoff.since ? ` · ${formatTime(c.handoff.since)}` : ""}
            </span>
          ) : null}
          {resolved ? <span className="chip chip-ok conv-head-chip">Resolvida</span> : null}
        </div>
        <div className="mono muted conv-head-phone">{formatPhone(c.contact.phone)}</div>
      </div>
      <div className="conv-head-actions">
        {compact ? null : (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button aria-label="Responsável pela conversa">
                  {c.assignedTo ? <Avatar name={c.assignedTo.name} size={20} tone="nav" /> : null}
                  <span className="ellipsis" style={{ maxWidth: 120 }}>
                    {c.assignedTo
                      ? c.assignedTo.id === meId
                        ? "Você"
                        : firstName(c.assignedTo.name)
                      : "Atribuir"}
                  </span>
                  <ChevronDown aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" label="Atribuir conversa">
                <DropdownMenuLabel>Atribuir a</DropdownMenuLabel>
                {assignItems}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button onClick={toggleStatus} disabled={update.isPending}>
              {resolved ? <RotateCcw aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
              {resolved ? "Reabrir" : "Resolver"}
            </Button>
          </>
        )}
        {onOpenPanel ? (
          <Tooltip label="Ficha e card" below>
            <Button size="icon" onClick={onOpenPanel} aria-label="Ficha e card">
              <PanelRight aria-hidden="true" />
            </Button>
          </Tooltip>
        ) : null}
        {compact ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Mais ações">
                <MoreVertical aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" label="Mais ações">
              <DropdownMenuItem onSelect={toggleStatus}>
                {resolved ? <RotateCcw aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
                {resolved ? "Reabrir conversa" : "Resolver conversa"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Atribuir a</DropdownMenuLabel>
              {assignItems}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </header>
  );
}

type Row =
  | { kind: "day"; key: string; label: string }
  | { kind: "handoff"; key: string; handoff: Handoff }
  | { kind: "msg"; key: string; message: Message };

function dayTitle(iso: string, now: number): string {
  const k = dayKey(iso);
  if (k === dayKey(now)) return "Hoje";
  if (k === dayKey(now - 86_400_000)) return "Ontem";
  return formatLongDay(iso);
}

function buildRows(items: Message[], handoff: Handoff | null, complete: boolean): Row[] {
  const rows: Row[] = [];
  const now = Date.now();
  let lastDay = "";
  let handoffDone = !handoff?.active || !handoff.since;
  const handoffRow = (): Row => ({ kind: "handoff", key: "handoff", handoff: handoff as Handoff });
  if (!handoffDone && !complete && items[0] && handoff?.since && handoff.since < items[0].sentAt)
    handoffDone = true; // o bastão ficou nas páginas antigas ainda não carregadas
  for (const m of items) {
    if (!handoffDone && handoff?.since && m.sentAt > handoff.since) {
      rows.push(handoffRow());
      handoffDone = true;
    }
    const d = dayKey(m.sentAt);
    if (d !== lastDay) {
      rows.push({ kind: "day", key: `d-${d}`, label: dayTitle(m.sentAt, now) });
      lastDay = d;
    }
    rows.push({ kind: "msg", key: m.id, message: m });
  }
  if (!handoffDone) rows.push(handoffRow());
  return rows;
}

function MessageThread({ conversation }: { conversation: ConversationDetail }) {
  const session = useSession();
  const meId = session.user.id;
  const msgs = useMessages(conversation.id);
  const retry = useRetryMessage(conversation.id);
  const scrollRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastId = useRef<string | null>(null);
  const keepFromBottom = useRef<number | null>(null);
  const [newBelow, setNewBelow] = useState(false);

  const items = useMemo(
    () =>
      (msgs.data?.pages ?? [])
        .slice()
        .reverse()
        .flatMap((p) => p.items),
    [msgs.data],
  );
  const rows = useMemo(
    () => buildRows(items, conversation.handoff, !msgs.hasNextPage),
    [items, conversation.handoff, msgs.hasNextPage],
  );

  const toBottom = (smooth: boolean) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth && !prefersReducedMotion() ? "smooth" : "auto",
    });
  };

  useLayoutEffect(() => {
    const el = scrollRef.current;
    const last = items.at(-1);
    if (!el || !last) return;
    if (keepFromBottom.current !== null) {
      // carregou mensagens antigas: mantém o que estava na tela
      el.scrollTop = el.scrollHeight - keepFromBottom.current;
      keepFromBottom.current = null;
      return;
    }
    if (lastId.current === null) {
      el.scrollTop = el.scrollHeight;
      lastId.current = last.id;
      return;
    }
    if (last.id !== lastId.current) {
      lastId.current = last.id;
      const mine =
        last.direction === "out" && last.author.type === "user" && last.author.id === meId;
      if (atBottom.current || mine) toBottom(true);
      else setNewBelow(true);
    }
  });

  // imagens e mídias que terminam de carregar não tiram a conversa do fim
  useEffect(() => {
    const inner = innerRef.current;
    const el = scrollRef.current;
    if (!inner || !el) return;
    const ro = new ResizeObserver(() => {
      if (atBottom.current && keepFromBottom.current === null) el.scrollTop = el.scrollHeight;
    });
    ro.observe(inner);
    return () => ro.disconnect();
  }, []);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (atBottom.current) setNewBelow(false);
  };

  const loadOlder = () => {
    const el = scrollRef.current;
    if (el) keepFromBottom.current = el.scrollHeight - el.scrollTop;
    void msgs.fetchNextPage();
  };

  return (
    <div className="thread-wrap">
      <div
        ref={scrollRef}
        className="thread"
        onScroll={onScroll}
        role="log"
        aria-live="polite"
        aria-label="Mensagens"
        tabIndex={-1}
      >
        <div ref={innerRef} className="thread-inner">
          {msgs.hasNextPage ? (
            <Button
              size="sm"
              className="thread-older"
              onClick={loadOlder}
              disabled={msgs.isFetchingNextPage}
            >
              {msgs.isFetchingNextPage ? "Carregando…" : "Carregar mensagens anteriores"}
            </Button>
          ) : null}
          {msgs.isLoading ? (
            <SkeletonLines rows={6} height={28} />
          ) : msgs.isError ? (
            <ErrorState error={msgs.error} onRetry={() => msgs.refetch()} />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={MessageSquareDashed}
              title="Nenhuma mensagem ainda"
              text="Escreva a primeira mensagem para este contato."
              className="conv-empty"
            />
          ) : (
            rows.map((r) =>
              r.kind === "day" ? (
                <div key={r.key} className="thread-day">
                  <span className="chip chip-mute">{r.label}</span>
                </div>
              ) : r.kind === "handoff" ? (
                <div key={r.key} className="thread-handoff">
                  <span className="chip chip-hand">
                    <Hand aria-hidden="true" />
                    Ana passou o bastão{r.handoff.to ? ` para ${r.handoff.to}` : ""}
                    {r.handoff.reason ? ` · ${r.handoff.reason}` : ""}
                    {r.handoff.since ? ` · ${formatTime(r.handoff.since)}` : ""}
                  </span>
                </div>
              ) : (
                <MessageBubble
                  key={r.key}
                  message={r.message}
                  meId={meId}
                  retrying={retry.isPending && retry.variables === r.message.id}
                  onRetry={() =>
                    retry.mutate(r.message.id, { onError: (e) => toast.error(errorMessage(e)) })
                  }
                />
              ),
            )
          )}
        </div>
      </div>
      {newBelow ? (
        <button
          type="button"
          className="thread-new"
          onClick={() => {
            setNewBelow(false);
            toBottom(true);
          }}
        >
          <ArrowDown aria-hidden="true" />
          Novas mensagens
        </button>
      ) : null}
    </div>
  );
}
