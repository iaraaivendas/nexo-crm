import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { meQuery } from "../features/auth/api.ts";
import { apiErrorCode } from "../lib/api.ts";

/**
 * A API recusou o superadmin com `two_factor_required` enquanto o `me` guardado ainda dizia que o
 * segundo fator estava ligado (ele foi desligado no servidor). Sem isto as páginas só falhavam e a
 * aba parecia travada: o `me` é recarregado e, se o segundo fator estiver mesmo desligado, a pessoa
 * vai para a tela de ativar.
 */
export function TwoFactorGuard() {
  const qc = useQueryClient();
  const router = useRouter();

  useEffect(() => {
    let checking = false;
    const onError = async (error: unknown) => {
      if (checking || apiErrorCode(error) !== "two_factor_required") return;
      checking = true;
      try {
        const me = await qc.fetchQuery({ ...meQuery, staleTime: 0 });
        if (me?.user.role === "superadmin" && !me.user.twoFactorEnabled) {
          await router.navigate({ to: "/ativar-verificacao" });
        }
      } catch {
        // sem resposta do `me`: a própria página mostra o erro com "Tentar de novo"
      } finally {
        checking = false;
      }
    };
    const offQueries = qc.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error")
        void onError(event.action.error);
    });
    const offMutations = qc.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error")
        void onError(event.action.error);
    });
    return () => {
      offQueries();
      offMutations();
    };
  }, [qc, router]);

  return null;
}
