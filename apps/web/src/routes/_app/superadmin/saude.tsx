import { createFileRoute } from "@tanstack/react-router";
import { CalendarCheck, CircleCheck, RotateCcw, Smartphone } from "lucide-react";
import { CfgCard } from "../../../components/config/parts.tsx";
import { PageHeader } from "../../../components/page-header.tsx";
import { EmptyState, ErrorState, errorMessage } from "../../../components/states.tsx";
import { SaNav } from "../../../components/superadmin/sa-nav.tsx";
import { Button } from "../../../components/ui/button.tsx";
import { SkeletonLines } from "../../../components/ui/reveal.tsx";
import { toast } from "../../../components/ui/toast.tsx";
import type { ConnectionStatus } from "../../../features/connections/types.ts";
import { useHealth, useReprocessEvent } from "../../../features/superadmin/api.ts";
import type { WebhookEventRow } from "../../../features/superadmin/types.ts";
import { countLabel, formatAgo, formatDateTime } from "../../../lib/format.ts";
import { cn } from "../../../lib/utils.ts";

export const Route = createFileRoute("/_app/superadmin/saude")({
  component: SaudePage,
});

const CONN: Record<ConnectionStatus, { text: string; chip: string }> = {
  connected: { text: "Conectado", chip: "chip-ok" },
  connecting: { text: "Conectando", chip: "chip-hand" },
  disconnected: { text: "Desconectado", chip: "chip-danger" },
};

const SOURCE: Record<WebhookEventRow["source"], string> = {
  evolution: "Evolution",
  uazapi: "Orkesio",
  agent_api: "API de agentes",
};

/** fora do ar primeiro: desconectado, conectando, conectado */
const STATUS_ORDER: Record<ConnectionStatus, number> = {
  disconnected: 0,
  connecting: 1,
  connected: 2,
};
const byStatus = (a: { status: ConnectionStatus }, b: { status: ConnectionStatus }) =>
  STATUS_ORDER[a.status] - STATUS_ORDER[b.status];

function SaudePage() {
  const health = useHealth();
  const reprocess = useReprocessEvent();
  const h = health.data;
  const down = h?.connections.filter((c) => c.status !== "connected").length ?? 0;
  const googleErrors = h?.googleLinks.filter((g) => g.lastError).length ?? 0;

  return (
    <>
      <PageHeader
        title="Saúde"
        subtitle={
          h
            ? `${countLabel(h.events.length, "evento com erro", "eventos com erro")} · ${countLabel(down, "conexão fora do ar", "conexões fora do ar")} · atualiza a cada 30 s`
            : undefined
        }
      >
        <SaNav />
      </PageHeader>
      <div className="page-body">
        {health.isError ? (
          <ErrorState error={health.error} onRetry={() => void health.refetch()} />
        ) : !h ? (
          <section className="card cfg-card">
            <SkeletonLines rows={5} height={40} />
          </section>
        ) : (
          <div className="cfg-stack">
            <CfgCard
              labelledBy="saude-eventos"
              title="Eventos com erro"
              description="Webhooks da Evolution e chamadas da API de agentes que falharam ao processar. Reprocessar tenta de novo com o mesmo conteúdo."
            >
              {h.pendingEvents.count ? (
                <p className="muted" role="status">
                  <span className="chip chip-danger">
                    {countLabel(h.pendingEvents.count, "evento parado", "eventos parados")}
                  </span>{" "}
                  há mais de {h.pendingEvents.olderThanMinutes} min sem processar (o mais antigo
                  chegou {formatAgo(h.pendingEvents.oldestReceivedAt)}). O worker devolve esses
                  eventos à fila sozinho; se o número não baixar, ele pode estar parado.
                </p>
              ) : null}
              {h.events.length ? (
                <ul className="cfg-list" aria-label="Eventos com erro">
                  {h.events.map((e) => (
                    <li key={e.id} className="evrow">
                      <span className="evrow-main">
                        <span className="connrow-title">
                          <span className="chip chip-mute">{SOURCE[e.source]}</span>
                          <strong className="mono">{e.event}</strong>
                          <span className="muted">
                            {e.organization?.name ?? "sem organização"} · {e.origin}
                          </span>
                        </span>
                        <span className="evrow-error">{e.error}</span>
                        <span className="muted evrow-time">
                          Recebido em {formatDateTime(e.receivedAt)}
                        </span>
                      </span>
                      <Button
                        size="sm"
                        className="mrow-action"
                        disabled={reprocess.isPending && reprocess.variables === e.id}
                        aria-label={`Reprocessar ${e.event} de ${e.organization?.name ?? e.origin}`}
                        onClick={() =>
                          reprocess.mutate(e.id, {
                            onSuccess: () => toast(`Evento ${e.event} reprocessado.`),
                            onError: (err) => toast.error(errorMessage(err)),
                          })
                        }
                      >
                        <RotateCcw aria-hidden="true" />
                        Reprocessar
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  icon={CircleCheck}
                  title="Nenhum evento com erro"
                  text="Os webhooks e as chamadas dos agentes estão sendo processados."
                />
              )}
            </CfgCard>

            <div className="cfg-grid">
              <CfgCard
                labelledBy="saude-conexoes"
                title="Conexões de WhatsApp"
                description={
                  down
                    ? countLabel(down, "número fora do ar", "números fora do ar")
                    : "Todos os números conectados."
                }
              >
                <ul className="cfg-list" aria-label="Conexões de todas as organizações">
                  {[...h.connections].sort(byStatus).map((c) => (
                    <li key={`${c.organization.id}-${c.instanceName}`} className="connrow">
                      <span className={cn("connrow-icon", `is-${c.status}`)} aria-hidden="true">
                        <Smartphone />
                      </span>
                      <span className="mrow-main">
                        <strong className="ellipsis">{c.organization.name}</strong>
                        <span className="muted connrow-meta">
                          <span className="mono">{c.instanceName}</span> ·{" "}
                          {c.lastEventAt
                            ? `último evento ${formatAgo(c.lastEventAt)}`
                            : "sem eventos"}
                        </span>
                      </span>
                      <span className={cn("chip", CONN[c.status].chip)}>{CONN[c.status].text}</span>
                    </li>
                  ))}
                </ul>
              </CfgCard>
              <CfgCard
                labelledBy="saude-google"
                title="Google Calendar"
                description={
                  googleErrors
                    ? countLabel(googleErrors, "conta com erro de sync", "contas com erro de sync")
                    : `${countLabel(h.googleLinks.length, "conta conectada", "contas conectadas")}, sem erro.`
                }
              >
                {h.googleLinks.length ? (
                  <ul className="cfg-list" aria-label="Contas Google conectadas">
                    {h.googleLinks.map((g) => (
                      <li key={`${g.organization.id}-${g.userName}`} className="connrow">
                        <span
                          className={cn(
                            "connrow-icon",
                            g.lastError ? "is-disconnected" : "is-connected",
                          )}
                          aria-hidden="true"
                        >
                          <CalendarCheck />
                        </span>
                        <span className="mrow-main">
                          <strong className="ellipsis">{g.userName}</strong>
                          <span className="muted connrow-meta">
                            {g.organization.name} · sincronizado {formatAgo(g.lastSyncAt)}
                          </span>
                          {g.lastError ? <span className="evrow-error">{g.lastError}</span> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState icon={CalendarCheck} title="Nenhuma conta Google conectada" />
                )}
              </CfgCard>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
