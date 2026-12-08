import { PLAN_LABELS } from "@nexo/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Building2, LogIn, Plus } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "../../../components/page-header.tsx";
import { EmptyState, ErrorState } from "../../../components/states.tsx";
import { useEnterAs } from "../../../components/superadmin/enter-org.ts";
import { NewOrgDialog } from "../../../components/superadmin/new-org-dialog.tsx";
import { SaNav } from "../../../components/superadmin/sa-nav.tsx";
import { Button } from "../../../components/ui/button.tsx";
import { SkeletonLines } from "../../../components/ui/reveal.tsx";
import { isConnectionDown } from "../../../features/connections/status.ts";
import type { ConnectionStatus } from "../../../features/connections/types.ts";
import { useOrganizations } from "../../../features/superadmin/api.ts";
import { countLabel, formatAgo, formatPhone } from "../../../lib/format.ts";
import { cn } from "../../../lib/utils.ts";

export const Route = createFileRoute("/_app/superadmin/organizacoes/")({
  component: OrganizacoesPage,
});

const CONN: Record<ConnectionStatus, { text: string; chip: string }> = {
  connected: { text: "Conectado", chip: "chip-ok" },
  connecting: { text: "Conectando", chip: "chip-hand" },
  disconnected: { text: "Desconectado", chip: "chip-danger" },
};

function OrganizacoesPage() {
  const orgs = useOrganizations();
  const enter = useEnterAs();
  const [creating, setCreating] = useState(false);
  const list = orgs.data ?? [];
  const down = list.filter((o) => isConnectionDown(o.connectionStatus)).length;

  return (
    <>
      <PageHeader
        title="Organizações"
        subtitle={
          orgs.data
            ? `${countLabel(list.length, "organização", "organizações")}${down ? ` · ${countLabel(down, "com WhatsApp fora do ar", "com WhatsApp fora do ar")}` : ""}`
            : undefined
        }
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" />
            Nova organização
          </Button>
        }
      >
        <SaNav />
      </PageHeader>
      <div className="page-body">
        <section className="card sa-card" aria-label="Organizações">
          {orgs.isError ? (
            <ErrorState error={orgs.error} onRetry={() => void orgs.refetch()} />
          ) : orgs.isLoading ? (
            <SkeletonLines rows={4} height={44} />
          ) : list.length ? (
            <>
              <div className="sa-row sa-head label" aria-hidden="true">
                <span>Organização</span>
                <span>Plano</span>
                <span>Pessoas</span>
                <span>WhatsApp</span>
                <span>Último evento</span>
                <span>Erros 24 h</span>
                <span />
              </div>
              <ul className="sa-list" aria-label="Lista de organizações">
                {list.map((o) => {
                  const conn = o.connectionStatus ? CONN[o.connectionStatus] : null;
                  return (
                    <li
                      key={o.id}
                      className={cn("sa-row", isConnectionDown(o.connectionStatus) && "is-alert")}
                    >
                      <span className="sa-org">
                        <Link
                          to="/superadmin/organizacoes/$id"
                          params={{ id: o.id }}
                          className="link sa-org-name"
                        >
                          {o.name}
                        </Link>
                        <span className="mono muted">{o.slug}</span>
                      </span>
                      <span>
                        <span className="sa-cell-label">Plano </span>
                        <span className="chip chip-prem">{PLAN_LABELS[o.plan]}</span>
                      </span>
                      <span className="num">
                        <span className="sa-cell-label">Pessoas </span>
                        {o.membersCount}
                      </span>
                      <span className="sa-conn">
                        {conn ? (
                          <span className={cn("chip", conn.chip)}>{conn.text}</span>
                        ) : (
                          <span className="chip chip-mute">Sem número</span>
                        )}
                        {o.connectionPhone ? (
                          <span className="mono muted">{formatPhone(o.connectionPhone)}</span>
                        ) : null}
                      </span>
                      <span className="muted">
                        <span className="sa-cell-label">Último evento </span>
                        {formatAgo(o.lastEventAt)}
                      </span>
                      <span>
                        <span className="sa-cell-label">Erros nas últimas 24 h </span>
                        {o.errorsLast24h ? (
                          <Link
                            to="/superadmin/saude"
                            className="chip chip-danger sa-err"
                            aria-label={`${countLabel(o.errorsLast24h, "erro", "erros")} em ${o.name}: abrir Saúde`}
                          >
                            {o.errorsLast24h}
                          </Link>
                        ) : (
                          <span className="muted num">0</span>
                        )}
                      </span>
                      <span className="sa-actions">
                        <Button
                          size="sm"
                          disabled={enter.pending}
                          aria-label={`Entrar como superadmin em ${o.name}`}
                          onClick={() => enter.run(o)}
                        >
                          <LogIn aria-hidden="true" />
                          Entrar como
                        </Button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <EmptyState
              icon={Building2}
              title="Nenhuma organização ainda"
              text="Crie a primeira organização e convide o admin dela."
            />
          )}
        </section>
      </div>
      <NewOrgDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
