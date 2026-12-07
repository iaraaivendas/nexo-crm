import { XIcon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { createContext, type ReactNode, useContext, useState } from "react";
import { type PresencePhase, phaseClass, usePresence } from "../../hooks/use-presence.ts";
import { cn } from "../../lib/utils.ts";

const PhaseContext = createContext<PresencePhase>("idle");

/**
 * Diálogo do shadcn/ui (Radix) com a transição 06-modal da transitions-dev:
 * `.t-modal` sobe da escala `--modal-scale`, e no fechamento fica montado até `--modal-close-dur`.
 */
function Dialog({
  open,
  defaultOpen = false,
  onOpenChange,
  children,
}: {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [inner, setInner] = useState(defaultOpen);
  const isOpen = open ?? inner;
  const { mounted, phase } = usePresence(isOpen, "--modal-close-dur", 150);
  const set = (v: boolean) => {
    if (open === undefined) setInner(v);
    onOpenChange?.(v);
  };
  return (
    <DialogPrimitive.Root open={mounted} onOpenChange={set}>
      <PhaseContext.Provider value={phase}>{children}</PhaseContext.Provider>
    </DialogPrimitive.Root>
  );
}

const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

function DialogContent({
  title,
  description,
  children,
  className,
  wide = false,
  hideClose = false,
  initialFocus,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  className?: string;
  wide?: boolean;
  hideClose?: boolean;
  /** seletor do elemento que recebe o foco ao abrir */
  initialFocus?: string;
}) {
  const phase = useContext(PhaseContext);
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={cn("overlay", phase === "open" && "is-open")} />
      <div className="dialog-frame">
        <DialogPrimitive.Content
          className={cn("dialog t-modal", wide && "dialog--wide", phaseClass(phase), className)}
          onOpenAutoFocus={(e) => {
            if (!initialFocus) return;
            const el = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>(
              initialFocus,
            );
            if (el) {
              e.preventDefault();
              el.focus();
            }
          }}
        >
          <div className="flex flex-col gap-1.5 pr-8">
            <DialogPrimitive.Title className="section-title section-title--lg">
              {title}
            </DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="muted" style={{ fontSize: 14 }}>
                {description}
              </DialogPrimitive.Description>
            ) : (
              <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
            )}
          </div>
          {children}
          {hideClose ? null : (
            <DialogPrimitive.Close
              className="btn btn--ghost btn--icon btn--sm dialog-close"
              aria-label="Fechar"
            >
              <XIcon aria-hidden="true" />
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </div>
    </DialogPrimitive.Portal>
  );
}

function DialogFooter({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("dialog-footer", className)}>{children}</div>;
}

export { Dialog, DialogClose, DialogContent, DialogFooter, DialogTrigger };
