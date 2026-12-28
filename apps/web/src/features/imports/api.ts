import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../lib/api.ts";
import type {
  ContactMapping,
  ContactPreview,
  HistoryPreview,
  HistoryRequest,
  HistoryTotals,
  ImportBatchItem,
  UndoSummary,
} from "./types.ts";

type ContactRequest = { content: string; mapping: ContactMapping };
/** `batchId` é o lote que pode ser desfeito; null quando nada mudou. */
type Applied<T> = { totals: T; batchId: string | null };

/** O arquivo vai no corpo e volta processado: a API não guarda cópia. */
export function useContactImportPreview() {
  return useMutation({
    mutationFn: (body: ContactRequest) =>
      apiFetch<ContactPreview>("/api/org/imports/contacts/preview", { method: "POST", json: body }),
  });
}

export function useContactImport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ContactRequest) =>
      apiFetch<Applied<ContactPreview["totals"]>>("/api/org/imports/contacts", {
        method: "POST",
        json: body,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["contacts"] });
      void qc.invalidateQueries({ queryKey: ["imports"] });
    },
  });
}

/** Telas que mostram o que a importação de histórico grava ou o desfazer tira. */
const IMPORTED_SCREENS = [
  "contacts",
  "contact",
  "conversations",
  "conversation",
  "messages",
  "conversation-counts",
  "timeline",
  "deals",
  "imports",
];

function refreshImported(qc: QueryClient) {
  for (const key of IMPORTED_SCREENS) void qc.invalidateQueries({ queryKey: [key] });
}

export function useHistoryPreview() {
  return useMutation({
    mutationFn: (body: HistoryRequest) =>
      apiFetch<HistoryPreview>("/api/org/imports/history/preview", { method: "POST", json: body }),
  });
}

export function useHistoryImport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: HistoryRequest) =>
      apiFetch<Applied<HistoryTotals>>("/api/org/imports/history", {
        method: "POST",
        json: body,
      }),
    onSuccess: () => refreshImported(qc),
  });
}

/** As últimas importações da organização, com o prazo para desfazer. */
export function useImportBatches() {
  return useQuery({
    queryKey: ["imports"],
    queryFn: () => apiFetch<{ items: ImportBatchItem[] }>("/api/org/imports"),
  });
}

/** O que desfazer faria agora; refeito toda vez que a confirmação abre. */
export function useUndoPreview(batchId: string | null) {
  return useQuery({
    // Fora do prefixo ["imports"]: desfazer recarrega a lista, e a prévia não pode ir junto.
    queryKey: ["import-undo-preview", batchId],
    queryFn: () =>
      apiFetch<UndoSummary>(`/api/org/imports/${batchId}/undo/preview`, {
        method: "POST",
        json: {},
      }),
    enabled: batchId !== null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

export function useUndoImport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (batchId: string) =>
      apiFetch<UndoSummary>(`/api/org/imports/${batchId}/undo`, { method: "POST", json: {} }),
    onSuccess: () => refreshImported(qc),
  });
}
