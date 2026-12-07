import { Popover as PopoverPrimitive } from "radix-ui";
import { createContext, type ReactNode, useContext, useState } from "react";
import { type PresencePhase, phaseClass, usePresence } from "../../hooks/use-presence.ts";
import { cn } from "../../lib/utils.ts";

const PhaseContext = createContext<PresencePhase>("idle");

/** Popover do shadcn/ui (Radix) com a mesma transição dos menus (05-menu-dropdown). */
function Popover({
  open,
  onOpenChange,
  children,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [inner, setInner] = useState(false);
  const isOpen = open ?? inner;
  const { mounted, phase } = usePresence(isOpen, "--dropdown-close-dur", 150);
  const set = (v: boolean) => {
    if (open === undefined) setInner(v);
    onOpenChange?.(v);
  };
  return (
    <PopoverPrimitive.Root open={mounted} onOpenChange={set}>
      <PhaseContext.Provider value={phase}>{children}</PhaseContext.Provider>
    </PopoverPrimitive.Root>
  );
}

const PopoverTrigger = PopoverPrimitive.Trigger;
const PopoverClose = PopoverPrimitive.Close;
const PopoverAnchor = PopoverPrimitive.Anchor;

function PopoverContent({
  align = "start",
  className,
  children,
  label,
}: {
  align?: "start" | "center" | "end";
  className?: string;
  children: ReactNode;
  label: string;
}) {
  const phase = useContext(PhaseContext);
  const h = align === "start" ? "left" : align === "end" ? "right" : "center";
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align={align}
        sideOffset={6}
        collisionPadding={8}
        aria-label={label}
        data-origin={`top-${h}`}
        className={cn("popover t-dropdown", phaseClass(phase), className)}
      >
        {children}
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
}

export { Popover, PopoverAnchor, PopoverClose, PopoverContent, PopoverTrigger };
