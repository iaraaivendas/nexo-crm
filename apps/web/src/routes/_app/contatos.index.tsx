import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "../../components/page-header.tsx";
import { validateContatosSearch } from "../../lib/search.ts";

export const Route = createFileRoute("/_app/contatos/")({
  validateSearch: validateContatosSearch,
  component: () => <PageHeader title="Contatos" />,
});
