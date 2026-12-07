import { AlertTriangle, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { apiErrorCode, isApiError } from "../lib/api.ts";
import { cn } from "../lib/utils.ts";
import { Button } from "./ui/button.tsx";
import { SkeletonLines } from "./ui/reveal.tsx";

/** Estado vazio padrão: ícone, título curto, uma frase e, se fizer sentido, uma ação. */
export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
  dashed = false,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  text?: ReactNode;
  action?: ReactNode;
  dashed?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("state", dashed && "state--dashed", className)}>
      {Icon ? <Icon aria-hidden="true" /> : null}
      <strong>{title}</strong>
      {text ? <p>{text}</p> : null}
      {action ? <div style={{ marginTop: 6 }}>{action}</div> : null}
    </div>
  );
}

/** Mensagem legível para um erro de API. */
export function errorMessage(error: unknown): string {
  if (!isApiError(error)) return "Não foi possível falar com o servidor. Confira sua internet.";
  const code = apiErrorCode(error);
  if (error.status === 401) return "Sua sessão terminou. Entre de novo.";
  if (error.status === 403 && code === "read_only")
    return "Este item passou do limite do plano e está só para leitura.";
  if (error.status === 403) return "Você não tem permissão para isso.";
  if (error.status === 404) return "Não encontramos o que você procurou.";
  if (error.status === 429) return "Muitas tentativas seguidas. Espere um pouco.";
  if (error.status >= 500) return "O servidor teve um problema. Tente de novo em instantes.";
  return "Algo não saiu como esperado. Tente de novo.";
}

/** Estado de erro padrão com "Tentar de novo". */
export function ErrorState({
  error,
  onRetry,
  title = "Não deu para carregar",
  className,
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
  className?: string;
}) {
  return (
    <div className={cn("state", className)} role="alert">
      <AlertTriangle aria-hidden="true" style={{ color: "var(--warn-ink)" }} />
      <strong>{title}</strong>
      <p>{errorMessage(error)}</p>
      {onRetry ? (
        <Button size="sm" onClick={onRetry} style={{ marginTop: 6 }}>
          Tentar de novo
        </Button>
      ) : null}
    </div>
  );
}

/** Carregando: barras de esqueleto pulsando, com texto para leitor de tela. */
export function LoadingState({
  rows = 4,
  label = "Carregando",
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div role="status" aria-live="polite" style={{ padding: 8 }}>
      <span className="sr-only">{label}…</span>
      <div className="t-skel-skeleton is-pulsing" style={{ position: "static" }}>
        <SkeletonLines rows={rows} />
      </div>
    </div>
  );
}
