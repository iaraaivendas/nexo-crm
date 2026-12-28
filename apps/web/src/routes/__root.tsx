import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { PlanLimitHost } from "../components/plan-limit-dialog.tsx";
import { TwoFactorGuard } from "../components/two-factor-guard.tsx";
import { Toaster } from "../components/ui/toast.tsx";

const MockPanel =
  import.meta.env.VITE_MOCKS === "1"
    ? lazy(() => import("../mocks/mock-panel.tsx").then((m) => ({ default: m.MockPanel })))
    : null;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Root,
});

function Root() {
  return (
    <>
      <Outlet />
      <Toaster />
      <PlanLimitHost />
      <TwoFactorGuard />
      {MockPanel ? (
        <Suspense fallback={null}>
          <MockPanel />
        </Suspense>
      ) : null}
    </>
  );
}
