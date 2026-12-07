import { PLAN_LABELS, requiredPlanFor } from "@nexo/shared";
import { createFileRoute } from "@tanstack/react-router";
import { Bot, Lock, Plus } from "lucide-react";
import { useState } from "react";
import { AgentCard } from "../../../components/agents/agent-card.tsx";
import { CfgCard } from "../../../components/config/parts.tsx";
import { showPlanLimit } from "../../../components/plan-limit-dialog.tsx";
import { EmptyState, ErrorState } from "../../../components/states.tsx";
import { Button } from "../../../components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../../../components/ui/dialog.tsx";
import { SkeletonLines } from "../../../components/ui/reveal.tsx";
import { useAgents } from "../../../features/agents/api.ts";
import { useSession } from "../../../features/auth/api.ts";
import { usePipelines } from "../../../features/pipelines/api.ts";

export const Route = createFileRoute("/_app/configuracoes/agentes")({
  component: AgentesPage,
});

function AgentesPage() {
  const session = useSession();
  const agents = useAgents();
  const pipelines = usePipelines();
  const [info, setInfo] = useState(false);
  const org = session.organization;
  if (!org) return null;
  const allowed = org.limits.agentApi;
  const list = agents.data ?? [];

  return (
    <div className="cfg-stack">
      <CfgCard
        labelledBy="cfg-agentes"
        title="Agentes e chaves de API"
        description={
          allowed
            ? "Agentes como a Ana movem cards e preenchem campos pela API. Aqui você acompanha cada um."
            : `A API de agentes não faz parte do plano ${PLAN_LABELS[org.plan]}.`
        }
        actions={
          <Button
            variant="primary"
            onClick={() => {
              if (allowed) setInfo(true);
              else showPlanLimit("agentApi", requiredPlanFor("agentApi", true) ?? "profissional");
            }}
          >
            {allowed ? <Plus aria-hidden="true" /> : <Lock aria-hidden="true" />}
            Novo agente
          </Button>
        }
      >
        {agents.isError ? (
          <ErrorState error={agents.error} onRetry={() => void agents.refetch()} />
        ) : agents.isLoading ? (
          <SkeletonLines rows={3} height={48} />
        ) : list.length ? (
          <div className="agent-list">
            {list.map((a) => (
              <AgentCard
                key={a.id}
                agent={a}
                stages={pipelines.data?.find((p) => p.id === a.pipeline.id)?.stages}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Bot}
            title="Nenhum agente ligado"
            text={
              allowed
                ? "Quando a I.Ara ligar um agente ao seu funil, ele aparece aqui com o mapa de etapas e as chaves."
                : "Com a API de agentes, um agente de IA pode mover cards do funil sozinho."
            }
          />
        )}
        <p className="cfg-note muted">
          A chave completa aparece uma vez só, para quem cria o agente. Aqui ficam só os primeiros
          caracteres, para reconhecer qual está em uso.
        </p>
      </CfgCard>

      <Dialog open={info} onOpenChange={setInfo}>
        <DialogContent
          title="Agentes são ligados pela I.Ara"
          description="Para ligar um agente novo (no n8n ou em outra ferramenta), fale com a I.Ara. A equipe cria o agente, mapeia as etapas do funil e entrega a chave de API."
        >
          <DialogFooter>
            <Button variant="primary" onClick={() => setInfo(false)}>
              Entendi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
