import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useSession } from "../../../features/auth/api.ts";

export const Route = createFileRoute("/_app/configuracoes/")({
  component: ConfiguracoesIndex,
});

/** `/configuracoes` abre a primeira seção que a pessoa pode ver. */
function ConfiguracoesIndex() {
  const session = useSession();
  return (
    <Navigate to={session.isAdmin ? "/configuracoes/time" : "/configuracoes/minha-conta"} replace />
  );
}
