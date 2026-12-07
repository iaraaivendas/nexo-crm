import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../lib/api.ts";
import type { Pipeline, PipelinePatch, StageInput } from "./types.ts";

export function usePipelines() {
  return useQuery({
    queryKey: ["pipelines"],
    queryFn: () => apiFetch<Pipeline[]>("/api/org/pipelines"),
  });
}

export function useCreatePipeline() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) =>
      apiFetch<Pipeline>("/api/org/pipelines", { method: "POST", json: { name } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["pipelines"] }),
  });
}

export function useUpdatePipeline() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: PipelinePatch & { id: string }) =>
      apiFetch<Pipeline>(`/api/org/pipelines/${id}`, { method: "PATCH", json: patch }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["pipelines"] }),
  });
}

export function useSaveStages() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, stages }: { id: string; stages: StageInput[] }) =>
      apiFetch<Pipeline>(`/api/org/pipelines/${id}/stages`, { method: "PUT", json: stages }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["pipelines"] });
      void qc.invalidateQueries({ queryKey: ["deals"] });
    },
  });
}
