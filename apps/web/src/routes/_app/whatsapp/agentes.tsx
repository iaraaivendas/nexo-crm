import { createFileRoute } from "@tanstack/react-router";
import { AgentsPage } from "../../../components/agents/agents-page.tsx";

export const Route = createFileRoute("/_app/whatsapp/agentes")({
  component: AgentsPage,
});
