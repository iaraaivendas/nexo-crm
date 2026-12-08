import { useQueryClient } from "@tanstack/react-query";
import { CircleCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useConnect, useConnectionQr } from "../../features/connections/api.ts";
import type { Connection } from "../../features/connections/types.ts";
import { apiErrorCode } from "../../lib/api.ts";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";
import { toast } from "../ui/toast.tsx";

/** Pede o QR ao abrir e renova enquanto a conexão está em "conectando". */
export function QrDialog({
  connection,
  onClose,
}: {
  connection: Connection | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const connect = useConnect();
  const [id, setId] = useState<string | null>(null);
  const qr = useConnectionQr(id);
  const status = qr.data?.status ?? connect.data?.status;
  const image = qr.data?.qrBase64 ?? (qr.data ? null : connect.data?.qrBase64);
  const done = status === "connected";

  // Pede um QR novo só quando abre. Ao fechar, o id sai e a renovação para: cada pedido de QR
  // passa pelo connect da Evolution e manteria o número em "conectando".
  // biome-ignore lint/correctness/useExhaustiveDependencies: só reage ao número aberto
  useEffect(() => {
    setId(null);
    if (!connection) return;
    let open = true;
    connect.reset();
    connect.mutate(connection.id, {
      onSuccess: () => {
        // fechou (ou trocou de número) antes do QR chegar: não começa a renovar
        if (!open) return;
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
    return () => {
      open = false;
    };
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
