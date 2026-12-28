import { PLAN_LABELS, requiredPlanFor } from "@nexo/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Bot, KeyRound, Link2, LogIn, Plus, Smartphone } from "lucide-react";
import { useState } from "react";
import { AgentCard } from "../../../components/agents/agent-card.tsx";
import { Avatar } from "../../../components/avatar.tsx";
import { CfgCard } from "../../../components/config/parts.tsx";
import { ProviderChip } from "../../../components/connections/provider-chip.tsx";
import { PageHeader } from "../../../components/page-header.tsx";
import { showPlanLimit } from "../../../components/plan-limit-dialog.tsx";
import { EmptyState, ErrorState, errorMessage } from "../../../components/states.tsx";
import { AgentDialog } from "../../../components/superadmin/agent-dialog.tsx";
import { AgentWebhookPanel } from "../../../components/superadmin/agent-webhook.tsx";
import { useEnterAs } from "../../../components/superadmin/enter-org.ts";
import { KeyDialog } from "../../../components/superadmin/key-dialog.tsx";
import { LinkConnectionDialog } from "../../../components/superadmin/link-connection-dialog.tsx";
import { PlanLimitsCard } from "../../../components/superadmin/plan-limits-card.tsx";
import { Button } from "../../../components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../../../components/ui/dialog.tsx";
import { SkeletonLines } from "../../../components/ui/reveal.tsx";
import { toast } from "../../../components/ui/toast.tsx";
import type { ApiKey } from "../../../features/agents/types.ts";
import type { ConnectionStatus } from "../../../features/connections/types.ts";
import {
  useCreateApiKey,
  useOrganizationDetail,
  useRevokeApiKey,
} from "../../../features/superadmin/api.ts";
import type { OrgDetail } from "../../../features/superadmin/types.ts";
import { formatAgo, formatDate, formatPhone } from "../../../lib/format.ts";
import { cn } from "../../../lib/utils.ts";

export const Route = createFileRoute("/_app/superadmin/organizacoes/$id")({
  component: OrgDetailPage,
});

const CONN: Record<ConnectionStatus, { text: string; chip: string }> = {
  connected: { text: "Conectado", chip: "chip-ok" },
  connecting: { text: "Conectando", chip: "chip-hand" },
  disconnected: { text: "Desconectado", chip: "chip-danger" },
};

function OrgDetailPage() {
  const { id } = Route.useParams();
  const org = useOrganizationDetail(id);
  const enter = useEnterAs();
  const o = org.data;

  return (
    <>
      <PageHeader
        title={o?.name ?? "Organização"}
        subtitle={
          o ? (
            <>
              <span className="mono">{o.slug}</span> · plano {PLAN_LABELS[o.plan]} · criada em{" "}
              {formatDate(o.createdAt)}
            </>
          ) : undefined
        }
        actions={
          <>
            <Button asChild variant="ghost">
              <Link to="/superadmin/organizacoes">
                <ArrowLeft aria-hidden="true" />
                Organizações
              </Link>
            </Button>
            {o ? (
              <Button variant="primary" disabled={enter.pending} onClick={() => enter.run(o)}>
                <LogIn aria-hidden="true" />
                Entrar como
              </Button>
            ) : null}
          </>
        }
      />
      <div className="page-body">
        {org.isError ? (
          <ErrorState error={org.error} onRetry={() => void org.refetch()} />
        ) : !o ? (
          <section className="card cfg-card">
            <SkeletonLines rows={5} height={36} />
          </section>
        ) : (
          <div className="cfg-grid sa-grid">
            <div className="cfg-stack">
              <PlanLimitsCard org={o} />
              <MembersCard org={o} />
            </div>
            <div className="cfg-stack">
              <ConnectionsCard org={o} />
              <AgentsCard org={o} />
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function ConnectionsCard({ org }: { org: OrgDetail }) {
  const [linking, setLinking] = useState(false);
  const limit = org.limits.whatsappConnections;
  return (
    <CfgCard
      labelledBy="sa-conexoes"
      title="Conexões de WhatsApp"
      description={`${org.connections.length} de ${limit} números do plano ${PLAN_LABELS[org.plan]}`}
      actions={
        <Button
          onClick={() => {
            const needed = org.connections.length + 1;
            if (needed <= limit) return setLinking(true);
            const plan = requiredPlanFor("whatsappConnections", needed);
            if (plan) showPlanLimit("whatsappConnections", plan);
            else toast.error(`O plano ${PLAN_LABELS[org.plan]} comporta até ${limit} números.`);
          }}
        >
          <Link2 aria-hidden="true" />
          Vincular número
        </Button>
      }
    >
      {org.connections.length ? (
        <ul className="cfg-list" aria-label="Números de WhatsApp">
          {org.connections.map((c) => (
            <li key={c.id} className="connrow">
              <span className={cn("connrow-icon", `is-${c.status}`)} aria-hidden="true">
                <Smartphone />
              </span>
              <span className="mrow-main">
                <span className="connrow-title">
                  <strong className="mono">{c.instanceName}</strong>
                  <span className={cn("chip", CONN[c.status].chip)}>{CONN[c.status].text}</span>
                  <ProviderChip provider={c.provider} />
                  {c.readOnly ? <span className="chip chip-mute">só leitura</span> : null}
                </span>
                <span className="muted connrow-meta">
                  {c.phone ? (
                    <span className="mono">{formatPhone(c.phone)}</span>
                  ) : (
                    "Nunca conectado"
                  )}
                  {" · "}
                  {c.lastEventAt ? `último evento ${formatAgo(c.lastEventAt)}` : "sem eventos"}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={Smartphone} title="Nenhum número vinculado" />
      )}
      <LinkConnectionDialog orgId={org.id} open={linking} onOpenChange={setLinking} />
    </CfgCard>
  );
}

function AgentsCard({ org }: { org: OrgDetail }) {
  const [creating, setCreating] = useState(false);
  const [revealed, setRevealed] = useState<{ agent: string; plain: string } | null>(null);
  const [revoking, setRevoking] = useState<{ agentId: string; key: ApiKey } | null>(null);
  const createKey = useCreateApiKey(org.id);
  const revoke = useRevokeApiKey(org.id);
  const allowed = org.limits.agentApi;

  const newKey = (agent: { id: string; name: string }) =>
    createKey.mutate(agent.id, {
      onSuccess: (k) => setRevealed({ agent: agent.name, plain: k.plain }),
      onError: (e) => toast.error(errorMessage(e)),
    });

  return (
    <CfgCard
      labelledBy="sa-agentes"
      title="Agentes e chaves de API"
      description={
        allowed
          ? "A chave completa aparece uma vez só, quando é gerada."
          : `O plano ${PLAN_LABELS[org.plan]} não inclui a API de agentes.`
      }
      actions={
        <Button
          onClick={() => {
            if (allowed) setCreating(true);
            else showPlanLimit("agentApi", requiredPlanFor("agentApi", true) ?? "profissional");
          }}
        >
          <Plus aria-hidden="true" />
          Novo agente
        </Button>
      }
    >
      {org.agents.length ? (
        <div className="agent-list">
          {org.agents.map((a) => (
            <AgentCard
              key={a.id}
              agent={a}
              stages={org.pipelines.find((p) => p.id === a.pipeline.id)?.stages}
              actions={
                <Button size="sm" disabled={createKey.isPending} onClick={() => newKey(a)}>
                  <KeyRound aria-hidden="true" />
                  Gerar chave
                </Button>
              }
              keyAction={(k) => (
                <Button
                  size="sm"
                  variant="ghost"
                  className="btn--danger"
                  aria-label={`Revogar a chave ${k.prefix}`}
                  onClick={() => setRevoking({ agentId: a.id, key: k })}
                >
                  Revogar
                </Button>
              )}
            >
              <AgentWebhookPanel orgId={org.id} agent={a} />
            </AgentCard>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={Bot}
          title="Nenhum agente"
          text={
            allowed
              ? "Crie o agente (ex.: Ana), mapeie as etapas e gere a chave para o n8n."
              : "Disponível a partir do plano Profissional."
          }
        />
      )}

      {creating ? (
        <AgentDialog
          orgId={org.id}
          pipelines={org.pipelines}
          open={creating}
          onOpenChange={setCreating}
          onCreated={(a) => newKey(a)}
        />
      ) : null}
      <KeyDialog
        agentName={revealed?.agent ?? ""}
        plain={revealed?.plain ?? null}
        onClose={() => setRevealed(null)}
      />
      <Dialog open={Boolean(revoking)} onOpenChange={(v) => !v && setRevoking(null)}>
        <DialogContent
          title={`Revogar a chave ${revoking?.key.prefix ?? ""}…?`}
          description="Chamadas com esta chave passam a ser recusadas na hora. Gere outra antes, se o agente precisa continuar."
        >
          <DialogFooter>
            <Button onClick={() => setRevoking(null)}>Cancelar</Button>
            <Button
              variant="danger"
              disabled={revoke.isPending}
              onClick={() =>
                revoking &&
                revoke.mutate(
                  { agentId: revoking.agentId, keyId: revoking.key.id },
                  {
                    onSuccess: () => {
                      toast(`Chave ${revoking.key.prefix}… revogada.`);
                      setRevoking(null);
                    },
                    onError: (e) => toast.error(errorMessage(e)),
                  },
                )
              }
            >
              Revogar chave
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </CfgCard>
  );
}

function MembersCard({ org }: { org: OrgDetail }) {
  return (
    <CfgCard
      labelledBy="sa-pessoas"
      title="Pessoas"
      description="Convites e papéis são do admin da organização (Configurações › Time)."
    >
      <ul className="cfg-list" aria-label="Pessoas da organização">
        {org.members.map((m) => (
          <li key={m.id} className={cn("mrow", !m.active && "is-off")}>
            <Avatar name={m.name} size={32} />
            <span className="mrow-main">
              <strong className="ellipsis">{m.name}</strong>
              <span className="muted ellipsis">{m.email}</span>
            </span>
            <span className="chip chip-mute">
              {m.role === "admin" ? "Admin" : "Usuário"}
              {m.active ? "" : " · desativado"}
            </span>
          </li>
        ))}
      </ul>
    </CfgCard>
  );
}
