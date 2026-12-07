import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../lib/api.ts";
import type { Organization, OrganizationPatch } from "./types.ts";

export function useOrganization() {
  return useQuery({ queryKey: ["org"], queryFn: () => apiFetch<Organization>("/api/org") });
}

export function useUpdateOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: OrganizationPatch) =>
      apiFetch<Organization>("/api/org", { method: "PATCH", json: patch }),
    onSuccess: (org) => {
      qc.setQueryData(["org"], org);
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useUploadLogo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.set("file", file);
      return apiFetch<{ logoUrl: string }>("/api/org/logo", { method: "POST", body });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["org"] });
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useRemoveLogo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch("/api/org/logo", { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["org"] });
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}
