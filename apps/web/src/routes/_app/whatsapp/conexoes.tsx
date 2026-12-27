import { createFileRoute } from "@tanstack/react-router";
import { ConnectionsPage } from "../../../components/connections/connections-page.tsx";

export const Route = createFileRoute("/_app/whatsapp/conexoes")({
  component: ConnectionsPage,
});
