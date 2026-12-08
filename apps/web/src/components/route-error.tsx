import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { ErrorState } from "./states.tsx";

/**
 * Erro ao abrir uma página (ex.: a checagem da sessão falhou porque a API está fora do ar).
 * "Tentar de novo" refaz o carregamento da rota; se a sessão tiver terminado, a própria rota
 * manda para o login. No PWA instalado não há botão de recarregar, então ele é o caminho de volta.
 */
export function RouteError({ error }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <main className="route-error">
      <ErrorState
        error={error}
        title="Não deu para abrir esta página"
        onRetry={() => void router.invalidate()}
      />
    </main>
  );
}
