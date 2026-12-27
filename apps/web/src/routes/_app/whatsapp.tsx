import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { EmptyState } from "../../components/states.tsx";
import { Button } from "../../components/ui/button.tsx";
import { currentWhatsappModule } from "../../components/whatsapp/modules.ts";
import { useSession } from "../../features/auth/api.ts";

export const Route = createFileRoute("/_app/whatsapp")({
  component: WhatsappLayout,
});

/** Módulos do WhatsApp fora das Conversas; o submenu fica no AppShell, comum às duas partes. */
function WhatsappLayout() {
  const session = useSession();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const current = currentWhatsappModule(pathname);

  if (current?.adminOnly && !session.isAdmin) {
    return (
      <EmptyState
        icon={Lock}
        title="Só quem é admin abre esta parte"
        text="Peça para um admin da sua organização, ou volte para as conversas."
        action={
          <Button asChild variant="primary">
            <Link to="/caixa">Abrir conversas</Link>
          </Button>
        }
        className="page-body"
      />
    );
  }
  return (
    <div className="page-body">
      {current ? <h1 className="page-title">{current.label}</h1> : null}
      <Outlet />
    </div>
  );
}
