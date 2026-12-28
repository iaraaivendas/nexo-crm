import { AlertTriangle, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { apiErrorCode, isApiError, validationIssues } from "../lib/api.ts";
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
/** Códigos da API com frase própria, valendo em qualquer tela. */
const CODE_MESSAGES: Record<string, string> = {
  instance_taken: "Essa instância já está ligada a outra organização.",
  uazapi_not_configured: "A Orkesio ainda não está configurada no servidor.",
  uazapi_invalid_instance: "Token da instância inválido.",
  uazapi_webhook_failed: "Não foi possível configurar o aviso da Orkesio. Tente de novo.",
  google_not_configured:
    "A integração com o Google ainda não foi ativada no Nexo. Fale com o suporte.",
  phone_locked: "Este número é o da conversa no WhatsApp e não muda por aqui.",
  duplicate: "Já existe um contato com este telefone.",
  deal_forbidden: "Só o responsável, o gestor ou o dono editam este card.",
  contact_forbidden: "Só o responsável pelo card, o gestor ou o dono editam este contato.",
  not_ai_handling: "A Ana já não está atendendo esta conversa.",
  not_paused: "Esta conversa já está com a Ana.",
  already_paused: "Esta conversa já foi assumida.",
  webhook_not_configured: "Salve o endereço do n8n e gere o segredo antes de testar.",
  import_undone: "Esta importação já foi desfeita.",
  import_expired: "Passou o prazo de 7 dias para desfazer esta importação.",
};

export function errorMessage(error: unknown): string {
  if (!isApiError(error)) return "Não foi possível falar com o servidor. Confira sua internet.";
  const code = apiErrorCode(error);
  const known = code ? CODE_MESSAGES[code] : undefined;
  if (known) return known;
  const firstIssue = Object.values(validationIssues(error))[0];
  if (firstIssue) return firstIssue;
  if (error.status === 401) return "Sua sessão terminou. Entre de novo.";
  if (error.status === 403 && code === "read_only")
    return "Este item passou do limite do plano e está só para leitura.";
  if (error.status === 403) return "Você não tem permissão para isso.";
  if (error.status === 404) return "Não encontramos o que você procurou.";
  if (error.status === 429) return "Muitas tentativas seguidas. Espere um pouco.";
  if (error.status >= 500) return "O servidor teve um problema. Tente de novo em instantes.";
  return "Algo não saiu como esperado. Tente de novo.";
}

/**
 * Erros de um formulário: o que cai num campo mostrado fica nele; o resto (campo que a
 * tela não mostra, ou erro sem validação) vira `form`, o erro geral.
 */
export function formErrors(error: unknown, shown: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  let rest: string | undefined;
  for (const [key, message] of Object.entries(validationIssues(error))) {
    if (shown.includes(key)) out[key] = message;
    else rest ??= message;
  }
  if (rest) out.form = rest;
  else if (Object.keys(out).length === 0) out.form = errorMessage(error);
  return out;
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
