import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../lib/api.ts";
import type { MemberRole } from "../auth/types.ts";
import type { Invitation, Member } from "./types.ts";

export function useMembers() {
  return useQuery({ queryKey: ["members"], queryFn: () => apiFetch<Member[]>("/api/org/members") });
}

export function useInvitations(enabled = true) {
  return useQuery({
    queryKey: ["invitations"],
    queryFn: () => apiFetch<Invitation[]>("/api/org/invitations"),
    enabled,
  });
}

export function useInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; role: MemberRole }) =>
      apiFetch<Invitation>("/api/org/invitations", { method: "POST", json: input }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["invitations"] }),
  });
}

export function useCancelInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/api/org/invitations/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["invitations"] }),
  });
}

export function useUpdateMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: string; active?: boolean; role?: MemberRole }) =>
      apiFetch<Member>(`/api/org/members/${id}`, { method: "PATCH", json: patch }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["members"] }),
  });
}
