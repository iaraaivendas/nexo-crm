import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "../../../components/page-header.tsx";

export const Route = createFileRoute("/_app/superadmin/organizacoes/")({
  component: () => <PageHeader title="Organizações" />,
});
