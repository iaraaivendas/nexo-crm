import { CheckIcon } from "lucide-react";
import { DropdownMenu as MenuPrimitive } from "radix-ui";
import { createContext, type ReactNode, useContext, useState } from "react";
import { type PresencePhase, phaseClass, usePresence } from "../../hooks/use-presence.ts";
import { cn } from "../../lib/utils.ts";

const PhaseContext = createContext<PresencePhase>("idle");

type Side = "top" | "bottom";
type Align = "start" | "center" | "end";

/** Menu do shadcn/ui (Radix) com a transição 05-menu-dropdown: cresce a partir do gatilho. */
function DropdownMenu({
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
    <MenuPrimitive.Root open={mounted} onOpenChange={set} modal={false}>
      <PhaseContext.Provider value={phase}>{children}</PhaseContext.Provider>
    </MenuPrimitive.Root>
  );
}

const DropdownMenuTrigger = MenuPrimitive.Trigger;

function originOf(side: Side, align: Align): string {
  const v = side === "bottom" ? "top" : "bottom";
  const h = align === "start" ? "left" : align === "end" ? "right" : "center";
  return `${v}-${h}`;
}

function DropdownMenuContent({
  side = "bottom",
  align = "start",
  className,
  children,
  label,
}: {
  side?: Side;
  align?: Align;
  className?: string;
  children: ReactNode;
  label?: string;
}) {
  const phase = useContext(PhaseContext);
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content
        side={side}
        align={align}
        sideOffset={6}
        collisionPadding={8}
        aria-label={label}
        data-origin={originOf(side, align)}
        className={cn("menu t-dropdown", phaseClass(phase), className)}
      >
        {children}
      </MenuPrimitive.Content>
    </MenuPrimitive.Portal>
  );
}

function DropdownMenuItem({
  className,
  ...props
}: React.ComponentProps<typeof MenuPrimitive.Item>) {
  return <MenuPrimitive.Item className={cn("menu-item", className)} {...props} />;
}

function DropdownMenuRadioGroup(props: React.ComponentProps<typeof MenuPrimitive.RadioGroup>) {
  return <MenuPrimitive.RadioGroup {...props} />;
}

function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof MenuPrimitive.RadioItem>) {
  return (
    <MenuPrimitive.RadioItem className={cn("menu-item", className)} {...props}>
      <span className="flex-1 min-w-0">{children}</span>
      <MenuPrimitive.ItemIndicator>
        <CheckIcon aria-hidden="true" style={{ color: "var(--accent)" }} />
      </MenuPrimitive.ItemIndicator>
    </MenuPrimitive.RadioItem>
  );
}

function DropdownMenuLabel({ children }: { children: ReactNode }) {
  return <MenuPrimitive.Label className="menu-label label">{children}</MenuPrimitive.Label>;
}

function DropdownMenuSeparator() {
  return <MenuPrimitive.Separator className="menu-sep" />;
}

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
};
