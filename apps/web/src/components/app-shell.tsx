import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BarChart3,
  CalendarDays,
  Columns3,
  LayoutDashboard,
  LogOut,
  type LucideIcon,
  MessageCircle,
  MoreHorizontal,
  Settings,
  ShieldCheck,
  TriangleAlert,
  UserRound,
  Users,
} from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { useSession, useSignOut } from "../features/auth/api.ts";
import { useConnections } from "../features/connections/api.ts";
import { downConnection } from "../features/connections/status.ts";
import { useConversationCounts } from "../features/conversations/api.ts";
import { formatAgo, formatPhone, initials } from "../lib/format.ts";
import { setTitleCount } from "../lib/notify.ts";
import { useRealtimeInvalidation } from "../lib/realtime.ts";
import { cn } from "../lib/utils.ts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import { inWhatsapp } from "./whatsapp/modules.ts";
import { WhatsappNav } from "./whatsapp/whatsapp-nav.tsx";

type NavItem = { to: string; label: string; icon: LucideIcon; exact?: boolean };

export const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Painel", icon: LayoutDashboard, exact: true },
  { to: "/caixa", label: "WhatsApp", icon: MessageCircle },
  { to: "/funil", label: "Funil", icon: Columns3 },
  { to: "/contatos", label: "Contatos", icon: Users },
  { to: "/agenda", label: "Agenda", icon: CalendarDays },
  { to: "/relatorios", label: "Relatórios", icon: BarChart3 },
  { to: "/configuracoes", label: "Configurações", icon: Settings },
];

/** Selo de novas mensagens (03-notification-badge): só o selo entra e pula, o ícone fica parado. */
function NavBadge({ count }: { count: number }) {
  const last = useRef(count);
  if (count > 0) last.current = count;
  return (
    <span className="t-badge" data-open={count > 0 ? "true" : "false"} aria-hidden="true">
      <span className="t-badge-dot nav-badge-dot num">
        {last.current > 99 ? "99+" : last.current}
      </span>
    </span>
  );
}

/** Contador no título. O som vem dos eventos em tempo real (lib/realtime.ts). */
function useUnreadAlerts(hasOrganization: boolean) {
  const counts = useConversationCounts({ enabled: hasOrganization });
  const unread = counts.data?.unread ?? 0;
  useEffect(() => {
    setTitleCount(unread);
  }, [unread]);
  useEffect(() => () => setTitleCount(0), []);
  return unread;
}

function useSignOutAndLeave() {
  const signOut = useSignOut();
  const navigate = useNavigate();
  return () =>
    signOut.mutate(undefined, {
      onSettled: () => void navigate({ to: "/login", search: { redirect: undefined } }),
    });
}

/** Estado do WhatsApp no topo: ícone com ponto colorido; o detalhe fica no título (passar o mouse). */
function ConnectionDot() {
  const { data } = useConnections();
  const conn = data?.find((c) => c.phone) ?? data?.[0];
  if (!conn) return null;
  const color =
    conn.status === "connected" ? "#1e7a46" : conn.status === "connecting" ? "#C9A227" : "#b3261e";
  const label =
    conn.status === "connected"
      ? "WhatsApp conectado"
      : conn.status === "connecting"
        ? "WhatsApp conectando"
        : "WhatsApp desconectado";
  const detail = [
    label,
    conn.phone ? formatPhone(conn.phone) : null,
    `último evento ${formatAgo(conn.lastEventAt)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <span
      role="status"
      title={detail}
      className="relative flex size-9 items-center justify-center rounded-full text-ink-2"
    >
      <MessageCircle size={20} aria-hidden="true" />
      <span
        className="absolute top-1.5 right-1.5 size-2.5 rounded-full ring-2 ring-white"
        style={{ background: color }}
        aria-hidden="true"
      />
      <span className="sr-only">{detail}</span>
    </span>
  );
}

/** Faixa fixa quando um número que já funcionou está fora do ar (caiu ou aguarda o QR). */
function ConnectionBanner({ isAdmin }: { isAdmin: boolean }) {
  const { data } = useConnections();
  const down = downConnection(data);
  if (!down) return null;
  const waitingQr = down.status === "connecting";
  return (
    <div className="conn-banner" role="alert">
      <TriangleAlert aria-hidden="true" />
      <span>
        {waitingQr
          ? `WhatsApp conectando (${formatPhone(down.phone)}): aguardando a leitura do QR code.`
          : `WhatsApp desconectado (${formatPhone(down.phone)}).`}{" "}
        As mensagens não estão saindo nem chegando.
      </span>
      {isAdmin ? (
        <Link to="/whatsapp/conexoes" className="link">
          {waitingQr ? "Ver QR code" : "Reconectar"}
        </Link>
      ) : (
        <span>
          {waitingQr ? "Peça a um admin para ler o QR code." : "Peça a um admin para reconectar."}
        </span>
      )}
    </div>
  );
}

export function AppShell({
  children,
  hideBottomNav = false,
  fullHeight = false,
}: {
  children: ReactNode;
  hideBottomNav?: boolean;
  /** a tela ocupa exatamente a altura da janela e rola por dentro (caixa, funil) */
  fullHeight?: boolean;
}) {
  const session = useSession();
  useRealtimeInvalidation(session.organization?.id ?? null);
  const unread = useUnreadAlerts(Boolean(session.organization));
  const signOut = useSignOutAndLeave();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isActive = (item: NavItem) => {
    if (item.to === "/caixa") return inWhatsapp(pathname);
    return item.exact
      ? pathname === item.to
      : pathname === item.to || pathname.startsWith(`${item.to}/`);
  };
  const org = session.organization;
  const roleLabel = session.isSuperadmin
    ? "superadmin"
    : session.membership?.role === "admin"
      ? "admin"
      : "usuário";
  const more = NAV_ITEMS.slice(5);
  const moreActive = more.some(isActive) || pathname.startsWith("/superadmin");

  return (
    <div className="app app--top">
      {/* Barra do topo no layout do Pipefy (clone em feat/ui-pipefy) */}
      <header className="app-topbar flex h-14 shrink-0 items-center gap-6 border-b border-line-2 bg-white px-6">
        <Link
          to="/"
          className="flex items-center gap-2 text-[19px] font-bold tracking-tight text-ink"
        >
          <span className="flex size-7 items-center justify-center rounded-lg bg-nav text-sm font-bold text-[#7fd1c3]">
            N
          </span>
          nexo
        </Link>
        <nav aria-label="Principal" className="hidden h-full items-center gap-1 lg:flex">
          {NAV_ITEMS.slice(0, 6).map((item) => (
            <Link
              key={item.to}
              to={item.to}
              aria-current={isActive(item) ? "page" : undefined}
              className={cn(
                "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors",
                isActive(item) ? "bg-line-2 text-ink" : "text-ink-2 hover:text-ink",
              )}
            >
              {item.label}
              {item.to === "/caixa" && unread > 0 ? (
                <span className="num rounded-full bg-primary px-1.5 text-[11px] leading-4 text-white">
                  {unread > 99 ? "99+" : unread}
                  <span className="sr-only"> com mensagem nova</span>
                </span>
              ) : null}
            </Link>
          ))}
          {session.isSuperadmin ? (
            <Link
              to="/superadmin/organizacoes"
              aria-current={pathname.startsWith("/superadmin") ? "page" : undefined}
              className={cn(
                "rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors",
                pathname.startsWith("/superadmin")
                  ? "bg-line-2 text-ink"
                  : "text-ink-2 hover:text-ink",
              )}
            >
              Superadmin
            </Link>
          ) : null}
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-1">
          {/* a empresa à vista: o superadmin que "entra como" sabe onde está mexendo */}
          {org ? (
            <span
              className="mr-2 hidden max-w-[220px] truncate text-[13px] font-medium text-ink-2 md:block"
              title={org.name}
            >
              {org.name}
            </span>
          ) : null}
          {org ? <ConnectionDot /> : null}
          <Link
            to="/configuracoes"
            aria-label="Configurações"
            title="Configurações"
            aria-current={pathname.startsWith("/configuracoes") ? "page" : undefined}
            className="flex size-9 items-center justify-center rounded-full text-ink-2 hover:bg-chip aria-[current=page]:bg-line-2 aria-[current=page]:text-ink"
          >
            <Settings size={20} aria-hidden="true" />
          </Link>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`Conta de ${session.user.name}`}
                title={session.user.name}
                className="ml-1 flex size-9 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--color-primary)_14%,white)] text-[13px] font-semibold text-primary"
              >
                {initials(session.user.name)}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" label="Conta">
              <div className="px-2 py-1.5 text-[13px] leading-5">
                <strong className="block">{session.user.name}</strong>
                <span className="text-ink-2">
                  {org?.name ?? "Sem organização"} · {roleLabel}
                </span>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link to="/configuracoes/minha-conta">
                  <UserRound aria-hidden="true" />
                  Minha conta
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={signOut}>
                <LogOut aria-hidden="true" />
                Sair
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div
        className={cn(
          "app-main",
          hideBottomNav && "no-bottom-nav",
          fullHeight && "app-main--fixed",
        )}
      >
        {org ? <ConnectionBanner isAdmin={session.isAdmin} /> : null}
        {org && inWhatsapp(pathname) ? (
          <WhatsappNav isAdmin={session.isAdmin} pathname={pathname} />
        ) : null}
        <div className="app-content">{children}</div>
      </div>

      <nav className={cn("bottom-nav", hideBottomNav && "is-hidden")} aria-label="Principal">
        {NAV_ITEMS.slice(0, 5).map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className="bottom-link"
            aria-current={isActive(item) ? "page" : undefined}
          >
            <span className="bottom-icon">
              <item.icon aria-hidden="true" />
              {item.to === "/caixa" ? <NavBadge count={unread} /> : null}
            </span>
            {item.label}
            {item.to === "/caixa" && unread > 0 ? (
              <span className="sr-only">, {unread} com mensagem nova</span>
            ) : null}
          </Link>
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={cn("bottom-link", moreActive && "active")}>
              <MoreHorizontal aria-hidden="true" />
              Mais
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end" label="Mais opções">
            {more.map((item) => (
              <DropdownMenuItem key={item.to} asChild>
                <Link to={item.to}>
                  <item.icon aria-hidden="true" />
                  {item.label}
                </Link>
              </DropdownMenuItem>
            ))}
            {session.isSuperadmin ? (
              <DropdownMenuItem asChild>
                <Link to="/superadmin/organizacoes">
                  <ShieldCheck aria-hidden="true" />
                  Superadmin
                </Link>
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem asChild>
              <Link to="/configuracoes/minha-conta">
                <UserRound aria-hidden="true" />
                Minha conta
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={signOut}>
              <LogOut aria-hidden="true" />
              Sair
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>
    </div>
  );
}
