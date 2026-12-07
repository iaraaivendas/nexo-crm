import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "../../components/page-header.tsx";
import { validateFunilSearch } from "../../lib/search.ts";

export const Route = createFileRoute("/_app/funil")({
  validateSearch: validateFunilSearch,
  component: () => <PageHeader title="Funil" />,
});
