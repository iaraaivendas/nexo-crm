import { PLAN_LABELS } from "@nexo/shared";
import { createFileRoute } from "@tanstack/react-router";
import { Lock, QrCode, Smartphone } from "lucide-react";
import { useState } from "react";
import { CfgCard } from "../../../components/config/parts.tsx";
import { QrDialog } from "../../../components/config/qr-dialog.tsx";
import { ProviderChip } from "../../../components/connections/provider-chip.tsx";
import { EmptyState, ErrorState } from "../../../components/states.tsx";
import { Button } from "../../../components/ui/button.tsx";
import { SkeletonLines } from "../../../components/ui/reveal.tsx";
import { useSession } from "../../../features/auth/api.ts";
import { useConnections } from "../../../features/connections/api.ts";
import type { Connection, ConnectionStatus } from "../../../features/connections/types.ts";
import { formatAgo, formatInt, formatPhone } from "../../../lib/format.ts";
import { cn } from "../../../lib/utils.ts";

export const Route = createFileRoute("/_app/configuracoes/conexoes")({
  component: ConexoesPage,
});

const STATUS: Record<ConnectionStatus, { text: string; chip: string }> = {
  connected: { text: "Conectado", chip: "chip-ok" },
  connecting: { text: "Conectando", chip: "chip-hand" },
  disconnected: { text: "Desconectado", chip: "chip-danger" },
};

function ConexoesPage() {
  const session = useSession();
  const connections = useConnections();
  const [pairing, setPairing] = useState<Connection | null>(null);
  const org = session.organization;
  if (!org) return null;
  const list = connections.data ?? [];
  const limit = org.limits.whatsappConnections;

  return (
    <div className="cfg-stack">
      <CfgCard
        labelledBy="cfg-conexoes"
        title="Conexões de WhatsApp"
        description={`${formatInt(list.length)} de ${formatInt(limit)} números do plano ${PLAN_LABELS[org.plan]}`}
      >
        {connections.isError ? (
          <ErrorState error={connections.error} onRetry={() => void connections.refetch()} />
        ) : connections.isLoading ? (
          <SkeletonLines rows={2} height={56} />
        ) : list.length ? (
          <ul className="cfg-list" aria-label="Números de WhatsApp">
            {list.map((c) => (
              <ConnectionRow key={c.id} connection={c} onConnect={() => setPairing(c)} />
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={Smartphone}
            title="Nenhum número vinculado"
            text="A equipe da I.Ara vincula o primeiro número com você. Depois é só ler o QR code aqui."
          />
        )}
        <p className="cfg-note muted">
          Se a conexão cair, todo o time vê o aviso “WhatsApp desconectado” e um admin reconecta
          aqui lendo um novo QR code. Para vincular outro número, fale com a I.Ara.
        </p>
      </CfgCard>
      <QrDialog connection={pairing} onClose={() => setPairing(null)} />
    </div>
  );
}

function ConnectionRow({
  connection: c,
  onConnect,
}: {
  connection: Connection;
  onConnect: () => void;
}) {
  const s = STATUS[c.status];
  return (
    <li className={cn("connrow", c.readOnly && "is-off")}>
      <span className={cn("connrow-icon", `is-${c.status}`)} aria-hidden="true">
        <Smartphone />
      </span>
      <span className="mrow-main">
        <span className="connrow-title">
          <strong className="ellipsis">{c.profileName ?? c.instanceName}</strong>
          <span className={cn("chip", s.chip)}>{s.text}</span>
          <ProviderChip provider={c.provider} />
          {c.readOnly ? (
            <span className="chip chip-mute">
              <Lock aria-hidden="true" />
              só leitura
            </span>
          ) : null}
        </span>
        <span className="muted connrow-meta">
          {c.phone ? <span className="mono">{formatPhone(c.phone)}</span> : "Nunca conectado"}
          {" · "}
          {c.lastEventAt ? `último evento ${formatAgo(c.lastEventAt)}` : "sem eventos ainda"}
          {" · "}
          <span className="mono">{c.instanceName}</span>
        </span>
        {c.readOnly ? (
          <span className="connrow-note muted">
            Passou do limite do plano: o número fica parado até sobrar vaga.
          </span>
        ) : null}
      </span>
      {c.readOnly || c.status === "connected" ? (
        <span className="mrow-action" />
      ) : (
        <Button
          variant={c.status === "disconnected" ? "primary" : "secondary"}
          className="mrow-action"
          onClick={onConnect}
        >
          <QrCode aria-hidden="true" />
          {c.status === "connecting" ? "Ver QR code" : "Conectar"}
        </Button>
      )}
    </li>
  );
}
