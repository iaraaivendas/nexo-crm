import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PageHeader } from "../../components/page-header.tsx";

export const Route = createFileRoute("/_app/configuracoes")({
  component: () => (
    <>
      <PageHeader title="Configurações" />
      <Outlet />
    </>
  ),
});
