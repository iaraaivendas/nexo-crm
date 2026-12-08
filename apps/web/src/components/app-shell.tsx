import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BarChart3,
  CalendarDays,
  Columns3,
  Inbox,
  LayoutDashboard,
  LogOut,
  type LucideIcon,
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
import { formatAgo, formatPhone } from "../lib/format.ts";
import { playPing, setTitleCount } from "../lib/notify.ts";
import { useRealtimeInvalidation } from "../lib/realtime.ts";
import { cn } from "../lib/utils.ts";
import { Avatar } from "./avatar.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";

type NavItem = { to: string; label: string; icon: LucideIcon; exact?: boolean };

export const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Painel", icon: LayoutDashboard, exact: true },
  { to: "/caixa", label: "Caixa", icon: Inbox },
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

function useUnreadAlerts() {
  const counts = useConversationCounts();
  const unread = counts.data?.unread ?? 0;
  const prev = useRef<number | null>(null);
  useEffect(() => {
    setTitleCount(unread);
    if (prev.current !== null && unread > prev.current) playPing();
    prev.current = unread;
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

function ConnectionCard() {
  const { data } = useConnections();
  const conn = data?.find((c) => c.phone) ?? data?.[0];
  if (!conn) return null;
  const color =
    conn.status === "connected" ? "#4ADE80" : conn.status === "connecting" ? "#E8C34A" : "#F08A6B";
  const label =
    conn.status === "connected"
      ? "WhatsApp conectado"
      : conn.status === "connecting"
        ? "WhatsApp conectando"
        : "WhatsApp desconectado";
  return (
    <div className="nav-status" role="status">
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 500 }}>
        <span className="status-dot" style={{ background: color }} aria-hidden="true" />
        {label}
      </div>
      {conn.phone ? <div className="mono">{formatPhone(conn.phone)}</div> : null}
      <small>Último evento {formatAgo(conn.lastEventAt)}</small>
    </div>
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
        <Link to="/configuracoes/conexoes" className="link">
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
  const unread = useUnreadAlerts();
  const signOut = useSignOutAndLeave();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isActive = (item: NavItem) =>
    item.exact ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`);
  const org = session.organization;
  const roleLabel = session.isSuperadmin
    ? "superadmin"
    : session.membership?.role === "admin"
      ? "admin"
      : "usuário";
  const more = NAV_ITEMS.slice(5);
  const moreActive = more.some(isActive) || pathname.startsWith("/superadmin");

  return (
    <div className="app">
      <nav className="side-nav on-dark" aria-label="Principal">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            {org?.logoUrl ? <img src={org.logoUrl} alt="" /> : "n"}
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="brand-name">nexo</div>
            <div className="brand-org ellipsis">{org?.name ?? "Sem organização"}</div>
          </div>
        </div>
        {NAV_ITEMS.slice(0, 6).map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className="nav-link"
            aria-current={isActive(item) ? "page" : undefined}
          >
            <item.icon aria-hidden="true" />
            <span className="nav-label">{item.label}</span>
            {item.to === "/caixa" ? (
              <span className="nav-badge-slot">
                <NavBadge count={unread} />
                {unread > 0 ? <span className="sr-only">{unread} com mensagem nova</span> : null}
              </span>
            ) : null}
          </Link>
        ))}
        <div style={{ flex: 1 }} />
        {session.isSuperadmin ? (
          <Link
            to="/superadmin/organizacoes"
            className="nav-link"
            aria-current={pathname.startsWith("/superadmin") ? "page" : undefined}
          >
            <ShieldCheck aria-hidden="true" />
            <span className="nav-label">Superadmin</span>
          </Link>
        ) : null}
        <Link
          to="/configuracoes"
          className="nav-link"
          aria-current={pathname.startsWith("/configuracoes") ? "page" : undefined}
        >
          <Settings aria-hidden="true" />
          <span className="nav-label">Configurações</span>
        </Link>
        {org ? <ConnectionCard /> : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="nav-user" aria-label={`Conta de ${session.user.name}`}>
              <Avatar name={session.user.name} size={30} tone="nav" />
              <span style={{ lineHeight: 1.2, minWidth: 0 }}>
                <strong className="ellipsis">{session.user.name}</strong>
                <span>{roleLabel}</span>
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" label="Conta">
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

      <div
        className={cn(
          "app-main",
          hideBottomNav && "no-bottom-nav",
          fullHeight && "app-main--fixed",
        )}
      >
        {org ? <ConnectionBanner isAdmin={session.isAdmin} /> : null}
        <div className="app-content">{children}</div>
      </div>

      <nav
        className={cn("bottom-nav on-dark", hideBottomNav && "is-hidden")}
        aria-label="Principal"
      >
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
