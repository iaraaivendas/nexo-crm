import { useNavigate } from "@tanstack/react-router";
import { useEnterOrganization } from "../../features/superadmin/api.ts";
import { errorMessage } from "../states.tsx";
import { toast } from "../ui/toast.tsx";

/** "Entrar como": troca a organização ativa e abre o Painel dela. */
export function useEnterAs() {
  const enter = useEnterOrganization();
  const navigate = useNavigate();
  const run = (org: { id: string; name: string }) =>
    enter.mutate(org.id, {
      onSuccess: () => {
        toast(`Você entrou em ${org.name}. Tudo fica registrado com o seu nome.`);
        void navigate({ to: "/" });
      },
      onError: (e) => toast.error(errorMessage(e)),
    });
  return { run, pending: enter.isPending, target: enter.variables };
}
