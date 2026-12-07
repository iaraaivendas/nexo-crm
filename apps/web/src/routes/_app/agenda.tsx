import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "../../components/page-header.tsx";
import { validateAgendaSearch } from "../../lib/search.ts";

export const Route = createFileRoute("/_app/agenda")({
  validateSearch: validateAgendaSearch,
  component: () => <PageHeader title="Agenda" />,
});
