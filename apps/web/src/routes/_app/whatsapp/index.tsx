import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/whatsapp/")({
  beforeLoad: () => {
    throw redirect({ to: "/caixa", search: {} });
  },
});
