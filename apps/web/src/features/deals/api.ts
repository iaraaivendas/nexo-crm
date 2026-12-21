import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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

const UPDATE_KEY = ["deal-update"];

/** Gravações de card em andamento ou na fila. A última recarrega os cards ao terminar. */
export const pendingDealUpdates = (qc: QueryClient) => qc.isMutating({ mutationKey: UPDATE_KEY });

export function useUpdateDeal() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: UPDATE_KEY,
    // Sem prazo, uma gravação travada seguraria as seguintes.
    mutationFn: ({ id, ...patch }: DealPatch & { id: string }) =>
      apiFetch<Deal>(`/api/org/deals/${id}`, {
        method: "PATCH",
        json: patch,
        signal: AbortSignal.timeout(20_000),
      }),
    // Uma gravação por vez, na ordem dos cliques: em paralelo, a mais antiga podia chegar por
    // último e desfazer a mais nova.
    scope: { id: "deal-update" },
    onSettled: () => {
      // recarregar com outra na fila traria o card sem ela: ele voltaria e iria de novo na tela
      if (pendingDealUpdates(qc) > 1) return;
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
