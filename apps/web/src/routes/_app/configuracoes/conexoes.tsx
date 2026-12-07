import { PLAN_LABELS } from "@nexo/shared";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CircleCheck, Lock, QrCode, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { CfgCard } from "../../../components/config/parts.tsx";
import { EmptyState, ErrorState, errorMessage } from "../../../components/states.tsx";
import { Button } from "../../../components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../../../components/ui/dialog.tsx";
import { SkeletonLines } from "../../../components/ui/reveal.tsx";
import { toast } from "../../../components/ui/toast.tsx";
import { useSession } from "../../../features/auth/api.ts";
import { useConnect, useConnectionQr, useConnections } from "../../../features/connections/api.ts";
import type { Connection, ConnectionStatus } from "../../../features/connections/types.ts";
import { apiErrorCode } from "../../../lib/api.ts";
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

/** Pede o QR ao abrir e renova enquanto a conexão está em "conectando". */
function QrDialog({ connection, onClose }: { connection: Connection | null; onClose: () => void }) {
  const qc = useQueryClient();
  const connect = useConnect();
  const [id, setId] = useState<string | null>(null);
  const qr = useConnectionQr(id);
  const status = qr.data?.status ?? connect.data?.status;
  const image = qr.data?.qrBase64 ?? (qr.data ? null : connect.data?.qrBase64);
  const done = status === "connected";

  // biome-ignore lint/correctness/useExhaustiveDependencies: pede um QR novo só quando abre
  useEffect(() => {
    if (!connection) return;
    connect.reset();
    setId(null);
    connect.mutate(connection.id, {
      onSuccess: () => {
        // descarta o estado de uma leitura anterior deste número
        qc.removeQueries({ queryKey: ["connection-qr", connection.id] });
        setId(connection.id);
      },
      onError: (e) =>
        toast.error(
          apiErrorCode(e) === "read_only"
            ? "Este número passou do limite do plano e está só leitura."
            : errorMessage(e),
        ),
    });
  }, [connection?.id]);

  useEffect(() => {
    if (done && connection) toast(`WhatsApp conectado: ${connection.profileName ?? "número"}.`);
  }, [done, connection]);

  return (
    <Dialog open={Boolean(connection)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        title={done ? "WhatsApp conectado" : "Conectar WhatsApp"}
        description={
          done
            ? "As mensagens voltam a entrar e sair pelo Nexo."
            : "Leia o código com o celular do número que vai atender."
        }
      >
        {done ? (
          <div className="qr-done" role="status">
            <CircleCheck aria-hidden="true" />
            <span>Tudo certo: o número já pode atender.</span>
          </div>
        ) : (
          <div className="qr-wrap">
            <div className="qr-box" aria-live="polite">
              {image ? (
                <img src={image} alt="QR code para conectar o WhatsApp" width={208} height={208} />
              ) : connect.isError ? (
                <span className="muted">Não deu para gerar o código.</span>
              ) : (
                <span className="qr-wait muted">Gerando código…</span>
              )}
            </div>
            <ol className="qr-steps">
              <li>Abra o WhatsApp no celular.</li>
              <li>
                Toque em <strong>Mais opções</strong> ou <strong>Configurações</strong> e depois em{" "}
                <strong>Aparelhos conectados</strong>.
              </li>
              <li>
                Toque em <strong>Conectar aparelho</strong> e aponte a câmera para o código.
              </li>
              <li className="muted">
                O código se renova sozinho enquanto esta janela está aberta.
              </li>
            </ol>
          </div>
        )}
        <DialogFooter>
          {done ? (
            <Button variant="primary" onClick={onClose}>
              Concluir
            </Button>
          ) : (
            <Button onClick={onClose}>Fechar</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
