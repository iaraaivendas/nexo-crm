import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../lib/api.ts";
import type { Agent } from "./types.ts";

export function useAgents(enabled = true) {
  return useQuery({
    queryKey: ["agents"],
    queryFn: () => apiFetch<Agent[]>("/api/org/agents"),
    enabled,
  });
}
