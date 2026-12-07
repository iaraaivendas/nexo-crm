import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "../../components/page-header.tsx";
import { validateCaixaSearch } from "../../lib/search.ts";

export const Route = createFileRoute("/_app/caixa")({
  validateSearch: validateCaixaSearch,
  component: () => <PageHeader title="Caixa" />,
});
