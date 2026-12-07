import { useQuery } from "@tanstack/react-query";
import { apiFetch, qs } from "../../lib/api.ts";
import type { Dashboard, DashboardFilters } from "./types.ts";

export function useDashboard(filters: DashboardFilters) {
  return useQuery({
    queryKey: ["dashboard", filters],
    queryFn: () => apiFetch<Dashboard>(`/api/org/dashboard${qs({ ...filters })}`),
    placeholderData: (prev) => prev,
    refetchInterval: 60_000,
  });
}
