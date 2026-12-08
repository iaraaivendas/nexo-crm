import { type LimitKey, PLAN_LABELS, type Plan } from "@nexo/shared";
import { Lock } from "lucide-react";
import { useSyncExternalStore } from "react";
import { isPlanLimitError } from "../lib/api.ts";
import { Button } from "./ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "./ui/dialog.tsx";

const LIMIT_TEXT: Record<LimitKey, string> = {
  pipelines: "Seu plano atual não comporta mais funis.",
  stagesPerPipeline: "Seu plano atual não comporta mais etapas neste funil.",
  users: "Seu plano atual não comporta mais pessoas no time.",
  whatsappConnections: "Seu plano atual não comporta mais números de WhatsApp.",
  agentApi: "Agentes e chaves de API não fazem parte do seu plano atual.",
  iaModule: "O módulo de IA não faz parte do seu plano atual.",
};

/** Aviso de limite do plano: diz qual plano libera e quem pode mudar. Nunca mostra preço. */
export function PlanLimitDialog({
  open,
  onOpenChange,
  limit,
  requiredPlan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  limit: LimitKey;
  requiredPlan: Plan | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={
          requiredPlan
            ? `Disponível no plano ${PLAN_LABELS[requiredPlan]}`
            : "Limite do plano atingido"
        }
        description={
          requiredPlan
            ? "Peça ao responsável pela sua conta para mudar o plano."
            : "Peça ao responsável pela sua conta para falar com o suporte do Nexo."
        }
      >
        <div className="plan-limit-note">
          <Lock aria-hidden="true" />
          <span>{LIMIT_TEXT[limit]}</span>
        </div>
        <DialogFooter>
          <Button variant="primary" onClick={() => onOpenChange(false)}>
            Entendi
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* Um aviso global: qualquer ação que receba `403 plan_limit` chama `showPlanLimit`. */
type State = { open: boolean; limit: LimitKey; requiredPlan: Plan | null };
let state: State = { open: false, limit: "pipelines", requiredPlan: "profissional" };
const listeners = new Set<() => void>();
function emit(next: State) {
  state = next;
  for (const l of listeners) l();
}

export function showPlanLimit(limit: LimitKey, requiredPlan: Plan | null) {
  emit({ open: true, limit, requiredPlan });
}

/** Abre o aviso se o erro for de limite do plano; devolve `true` quando tratou. */
export function handlePlanLimit(error: unknown): boolean {
  if (!isPlanLimitError(error)) return false;
  showPlanLimit(error.body.limit, error.body.requiredPlan);
  return true;
}

export function PlanLimitHost() {
  const s = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
  return (
    <PlanLimitDialog
      open={s.open}
      onOpenChange={(open) => emit({ ...s, open })}
      limit={s.limit}
      requiredPlan={s.requiredPlan}
    />
  );
}
