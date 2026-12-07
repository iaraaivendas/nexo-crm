import { Check, Copy, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";

/** Mostra a chave completa uma única vez, com botão de copiar. */
export function KeyDialog({
  agentName,
  plain,
  onClose,
}: {
  agentName: string;
  plain: string | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!plain) return;
    try {
      await navigator.clipboard.writeText(plain);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Dialog
      open={Boolean(plain)}
      onOpenChange={(v) => {
        if (!v) {
          setCopied(false);
          onClose();
        }
      }}
    >
      <DialogContent
        title={`Chave de API de ${agentName}`}
        description="Use no header da chamada do agente. Ela não aparece de novo."
      >
        <div className="key-box">
          <code className="mono key-plain">{plain}</code>
          <Button onClick={() => void copy()} aria-live="polite">
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? "Copiada" : "Copiar chave"}
          </Button>
        </div>
        <p className="notice notice--warn">
          <TriangleAlert aria-hidden="true" />
          <span>
            Guarde agora no n8n (ou onde o agente roda). Se perder, gere outra e revogue esta.
          </span>
        </p>
        <DialogFooter>
          <Button
            variant="primary"
            onClick={() => {
              setCopied(false);
              onClose();
            }}
          >
            Já guardei
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
