import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "../../components/page-header.tsx";
import { validatePainelSearch } from "../../components/painel/period.ts";

export const Route = createFileRoute("/_app/relatorios")({
  validateSearch: validatePainelSearch,
  component: () => <PageHeader title="Relatórios" />,
});
