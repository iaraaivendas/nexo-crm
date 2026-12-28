import { createFileRoute, Link, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { Building2 } from "lucide-react";
import { AppShell } from "../components/app-shell.tsx";
import { EmptyState } from "../components/states.tsx";
import { Button } from "../components/ui/button.tsx";
import { meQuery, useSession } from "../features/auth/api.ts";

export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me) throw redirect({ to: "/login", search: { redirect: location.href } });
    // superadmin só usa o Nexo depois de ligar o app autenticador
    if (me.user.role === "superadmin" && !me.user.twoFactorEnabled) {
      throw redirect({ to: "/ativar-verificacao" });
    }
    const inSuperadmin = location.pathname.startsWith("/superadmin");
    // fora de uma organização, o início do superadmin é a lista de organizações; as outras páginas
    // explicam que é preciso entrar em uma (AppLayout), em vez de voltar caladas para a lista
    if (me.user.role === "superadmin" && !me.organization && location.pathname === "/") {
      throw redirect({ to: "/superadmin/organizacoes" });
    }
    if (inSuperadmin && me.user.role !== "superadmin") throw redirect({ to: "/" });
    return { me };
  },
  component: AppLayout,
});

function AppLayout() {
  const session = useSession();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const inConversation = /^\/caixa\/[^/]+/.test(pathname);
  const needsOrg = !session.organization && !pathname.startsWith("/superadmin");
  return (
    <AppShell
      hideBottomNav={inConversation}
      fullHeight={
        pathname.startsWith("/caixa") ||
        pathname.startsWith("/funil") ||
        pathname.startsWith("/contatos/") ||
        pathname.startsWith("/agenda")
      }
    >
      {needsOrg && session.isSuperadmin ? (
        <EmptyState
          icon={Building2}
          title="Entre em uma organização para ver esta página"
          text="Como superadmin, você vê o Painel, o WhatsApp, a Agenda, os Relatórios e as outras páginas de uma clínica depois de abrir a organização dela em Organizações › Entrar como."
          action={
            <Button asChild variant="primary">
              <Link to="/superadmin/organizacoes">Ver organizações</Link>
            </Button>
          }
          className="page-body"
        />
      ) : needsOrg ? (
        <EmptyState
          icon={Building2}
          title="Você ainda não faz parte de uma organização"
          text="Peça ao responsável pela sua conta para enviar um convite."
          className="page-body"
        />
      ) : (
        <Outlet />
      )}
    </AppShell>
  );
}
