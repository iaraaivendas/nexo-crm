import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";
import { cn } from "../../lib/utils.ts";

/** Um par de botões no app inteiro: primário (preenchido) e secundário (contorno). */
const buttonVariants = cva("btn", {
  variants: {
    variant: {
      primary: "btn--primary",
      secondary: "",
      ghost: "btn--ghost",
      danger: "btn--danger",
    },
    size: {
      md: "",
      sm: "btn--sm",
      icon: "btn--icon",
      "icon-sm": "btn--sm btn--icon",
    },
  },
  defaultVariants: { variant: "secondary", size: "md" },
});

function Button({
  className,
  variant,
  size,
  asChild = false,
  type,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      type={asChild ? undefined : (type ?? "button")}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
