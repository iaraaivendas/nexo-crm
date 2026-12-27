import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../lib/api.ts";
import type {
  ContactMapping,
  ContactPreview,
  HistoryPreview,
  HistoryRequest,
  HistoryTotals,
} from "./types.ts";

type ContactRequest = { content: string; mapping: ContactMapping };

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
      apiFetch<Pick<ContactPreview, "totals">>("/api/org/imports/contacts", {
        method: "POST",
        json: body,
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["contacts"] }),
  });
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
      apiFetch<{ totals: HistoryTotals }>("/api/org/imports/history", {
        method: "POST",
        json: body,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["contacts"] });
      void qc.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
}
