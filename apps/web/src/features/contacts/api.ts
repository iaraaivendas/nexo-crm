import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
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

/** Tamanho de cada página da lista de contatos ("Mostrar mais" busca a próxima). */
export const CONTACT_PAGE = 50;

/** Lista de contatos paginada por offset: `items` junta as páginas já buscadas. */
export function useContactPages(filters: ContactFilters) {
  const query = useInfiniteQuery({
    queryKey: ["contacts", "pages", filters],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      apiFetch<ContactList>(
        `/api/org/contacts${qs({ ...filters, limit: CONTACT_PAGE, offset: pageParam })}`,
      ),
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0);
      return loaded < last.total && last.items.length > 0 ? loaded : undefined;
    },
    placeholderData: keepPreviousData,
  });
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const total = query.data?.pages.at(-1)?.total ?? 0;
  return { ...query, items, total };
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
      // a conversa aberta mostra o nome no cabeçalho (chave própria, no singular)
      void qc.invalidateQueries({ queryKey: ["conversation"] });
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
