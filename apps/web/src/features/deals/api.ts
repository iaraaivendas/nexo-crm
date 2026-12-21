import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, qs } from "../../lib/api.ts";
import type { Deal, DealCreate, DealFilters, DealPatch } from "./types.ts";

export function useDeals(filters: DealFilters | null) {
  return useQuery({
    queryKey: ["deals", filters],
    queryFn: () => apiFetch<Deal[]>(`/api/org/deals${qs({ ...filters })}`),
    enabled: Boolean(filters?.pipelineId),
    placeholderData: (prev) => prev,
  });
}

export function useCreateDeal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: DealCreate) =>
      apiFetch<Deal>("/api/org/deals", { method: "POST", json: input }),
    // Fica pendente até a ficha e a conversa voltarem com o card: o "Criar card" segue travado
    // e não sobra janela para um segundo clique criar um card repetido.
    onSuccess: async () => {
      void qc.invalidateQueries({ queryKey: ["contacts"] });
      void qc.invalidateQueries({ queryKey: ["conversations"] });
      void qc.invalidateQueries({ queryKey: ["timeline"] });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["deals"] }),
        qc.invalidateQueries({ queryKey: ["contact"] }),
        qc.invalidateQueries({ queryKey: ["conversation"] }),
      ]);
    },
  });
}

export function useUpdateDeal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: DealPatch & { id: string }) =>
      apiFetch<Deal>(`/api/org/deals/${id}`, { method: "PATCH", json: patch }),
    // Uma gravação por vez, na ordem dos cliques: em paralelo, a mais antiga podia chegar por
    // último e desfazer a mais nova.
    scope: { id: "deal-update" },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["deals"] });
      void qc.invalidateQueries({ queryKey: ["conversation"] });
      void qc.invalidateQueries({ queryKey: ["conversations"] });
      void qc.invalidateQueries({ queryKey: ["contact"] });
      void qc.invalidateQueries({ queryKey: ["timeline"] });
    },
  });
}

export function useDeal(id: string | null | undefined) {
  return useQuery({
    queryKey: ["deals", "one", id],
    queryFn: () => apiFetch<Deal>(`/api/org/deals/${id}`),
    enabled: Boolean(id),
  });
}
