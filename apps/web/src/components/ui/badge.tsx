import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "../../lib/utils.ts";

const badgeVariants = cva("chip", {
  variants: {
    tone: {
      ana: "chip-ana",
      hand: "chip-hand",
      ok: "chip-ok",
      mute: "chip-mute",
      prem: "chip-prem",
      danger: "chip-danger",
    },
  },
  defaultVariants: { tone: "mute" },
});

function Badge({
  className,
  tone,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export { Badge, badgeVariants };
