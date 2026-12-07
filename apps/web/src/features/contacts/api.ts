import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, qs } from "../../lib/api.ts";
import type { ConversationDetail } from "../conversations/types.ts";
import type {
  ContactCreate,
  ContactDetail,
  ContactFacets,
  ContactFilters,
  ContactList,
  ContactPatch,
  TimelineEvent,
  TimelineType,
} from "./types.ts";

export function useContacts(filters: ContactFilters & { limit?: number; offset?: number }) {
  return useQuery({
    queryKey: ["contacts", filters],
    queryFn: () => apiFetch<ContactList>(`/api/org/contacts${qs({ ...filters })}`),
    placeholderData: (prev) => prev,
  });
}

export function useContactFacets() {
  return useQuery({
    queryKey: ["contacts", "facets"],
    queryFn: () => apiFetch<ContactFacets>("/api/org/contacts/facets"),
    staleTime: 60_000,
  });
}

export function useContact(id: string | null) {
  return useQuery({
    queryKey: ["contact", id],
    queryFn: () => apiFetch<ContactDetail>(`/api/org/contacts/${id}`),
    enabled: Boolean(id),
  });
}

export function useTimeline(id: string | null, types: TimelineType[] = []) {
  return useQuery({
    queryKey: ["timeline", id, types],
    queryFn: () =>
      apiFetch<TimelineEvent[]>(`/api/org/contacts/${id}/timeline${qs({ type: types.join(",") })}`),
    enabled: Boolean(id),
  });
}

export function useCreateContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ContactCreate) =>
      apiFetch<ContactDetail>("/api/org/contacts", { method: "POST", json: input }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["contacts"] }),
  });
}

export function useUpdateContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: ContactPatch & { id: string }) =>
      apiFetch<ContactDetail>(`/api/org/contacts/${id}`, { method: "PATCH", json: patch }),
    onSuccess: (c) => {
      qc.setQueryData(["contact", c.id], c);
      void qc.invalidateQueries({ queryKey: ["contacts"] });
      void qc.invalidateQueries({ queryKey: ["timeline", c.id] });
      void qc.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
}

/** Abre (ou cria) a conversa do contato na conexão padrão. */
export function useStartConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (contactId: string) =>
      apiFetch<ConversationDetail>(`/api/org/contacts/${contactId}/conversations`, {
        method: "POST",
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["conversations"] });
      void qc.invalidateQueries({ queryKey: ["conversation-counts"] });
    },
  });
}
