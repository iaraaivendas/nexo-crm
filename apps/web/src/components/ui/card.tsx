import type * as React from "react";
import { cn } from "../../lib/utils.ts";

/** O único estilo de card do app. `asLink` liga a elevação de 2px no hover. */
function Card({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card" className={cn("card", className)} {...props} />;
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn("flex items-center justify-between gap-3", className)}
      {...props}
    />
  );
}

export { Card, CardHeader };
