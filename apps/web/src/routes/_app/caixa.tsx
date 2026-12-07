import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "../../components/page-header.tsx";

export const Route = createFileRoute("/_app/caixa")({
  component: () => <PageHeader title="Caixa" />,
});
