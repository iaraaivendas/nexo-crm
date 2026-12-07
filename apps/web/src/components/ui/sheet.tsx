import { XIcon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import type { ReactNode } from "react";
import { usePresence } from "../../hooks/use-presence.ts";
import { cn } from "../../lib/utils.ts";

/**
 * Painel lateral por cima do conteúdo (Radix Dialog) com a revelação 07-panel-reveal:
 * sobe um pouco, desfoca e aparece; no fechamento fica montado até `--panel-close-dur`.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  children,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  const { mounted, phase } = usePresence(open, "--panel-close-dur", 350);
  return (
    <DialogPrimitive.Root open={mounted} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={cn("overlay", phase === "open" && "is-open")} />
        <DialogPrimitive.Content
          className={cn("sheet t-panel-slide", className)}
          data-open={phase === "open" ? "true" : "false"}
          aria-describedby={undefined}
        >
          <div className="sheet-head">
            <DialogPrimitive.Title className="section-title">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Close className="btn btn--ghost btn--icon" aria-label="Fechar">
              <XIcon aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>
          <div className="sheet-body">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
