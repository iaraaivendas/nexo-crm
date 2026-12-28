import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";
import { usePageAttention } from "../../hooks/use-page-attention.ts";
import { apiFetch, qs } from "../../lib/api.ts";
import type {
  ConversationCounts,
  ConversationDetail,
  ConversationFilter,
  ConversationPatch,
  ConversationSummary,
  Message,
  MessagePage,
} from "./types.ts";

export function useConversations(filter: ConversationFilter, q: string) {
  return useQuery({
    queryKey: ["conversations", filter, q],
    queryFn: () => apiFetch<ConversationSummary[]>(`/api/org/conversations${qs({ filter, q })}`),
    placeholderData: (prev) => prev,
  });
}

/** `enabled: false` quando não há organização aberta (superadmin fora de uma clínica). */
export function useConversationCounts({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ["conversation-counts"],
    queryFn: () => apiFetch<ConversationCounts>("/api/org/conversations/counts"),
    refetchInterval: 60_000,
    enabled,
  });
}

export function useConversation(id: string | null) {
  return useQuery({
    queryKey: ["conversation", id],
    queryFn: () => apiFetch<ConversationDetail>(`/api/org/conversations/${id}`),
    enabled: Boolean(id),
  });
}

export function useMessages(id: string | null) {
  return useInfiniteQuery({
    queryKey: ["messages", id],
    queryFn: ({ pageParam }) =>
      apiFetch<MessagePage>(`/api/org/conversations/${id}/messages${qs({ before: pageParam })}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextBefore,
    enabled: Boolean(id),
  });
}

export function useUpdateConversation(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: ConversationPatch) =>
      apiFetch<ConversationDetail>(`/api/org/conversations/${id}`, {
        method: "PATCH",
        json: patch,
      }),
    onSuccess: (c) => {
      qc.setQueryData(["conversation", id], c);
      void qc.invalidateQueries({ queryKey: ["conversations"] });
      void qc.invalidateQueries({ queryKey: ["conversation-counts"] });
      void qc.invalidateQueries({ queryKey: ["timeline"] });
    },
  });
}

/** `POST /api/org/conversations/:id/takeover|handback`: "Assumir conversa" e "Devolver para a Ana". */
function useAiAction(id: string, action: "takeover" | "handback") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<ConversationDetail>(`/api/org/conversations/${id}/${action}`, { method: "POST" }),
    onSuccess: (c) => {
      qc.setQueryData(["conversation", id], c);
      void qc.invalidateQueries({ queryKey: ["conversations"] });
      void qc.invalidateQueries({ queryKey: ["conversation-counts"] });
      void qc.invalidateQueries({ queryKey: ["timeline"] });
      void qc.invalidateQueries({ queryKey: ["deals"] });
    },
  });
}

export const useTakeOverConversation = (id: string) => useAiAction(id, "takeover");
export const useHandBackConversation = (id: string) => useAiAction(id, "handback");

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/api/org/conversations/${id}/read`, { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["conversations"] });
      void qc.invalidateQueries({ queryKey: ["conversation-counts"] });
    },
  });
}

/**
 * Zera o contador da conversa aberta quando há mensagem não lida e alguém está olhando (aba
 * visível e janela em foco); se a mensagem chega com a página de lado, espera a pessoa voltar.
 */
export function useMarkReadWhenSeen(id: string, unread: number) {
  const markRead = useMarkRead();
  const seen = usePageAttention();
  // biome-ignore lint/correctness/useExhaustiveDependencies: mutate é estável o bastante; só reage ao id, ao contador e à atenção
  useEffect(() => {
    if (seen && unread > 0) markRead.mutate(id);
  }, [id, unread, seen]);
}

export function useSendMessage(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { text?: string; file?: File }) => {
      if (input.file) {
        const body = new FormData();
        body.set("file", input.file);
        if (input.text) body.set("text", input.text);
        return apiFetch<Message>(`/api/org/conversations/${id}/messages`, { method: "POST", body });
      }
      return apiFetch<Message>(`/api/org/conversations/${id}/messages`, {
        method: "POST",
        json: { text: input.text },
      });
    },
    onSuccess: (m) => {
      // A bolha entra já com o estado devolvido ("enviando"); o tempo real atualiza depois.
      qc.setQueryData<InfiniteData<MessagePage, string | null>>(["messages", id], (data) => {
        const [first, ...rest] = data?.pages ?? [];
        if (!data || !first || first.items.some((x) => x.id === m.id)) return data;
        return { ...data, pages: [{ ...first, items: [...first.items, m] }, ...rest] };
      });
      void qc.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
}

export function useRetryMessage(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (messageId: string) =>
      apiFetch<Message>(`/api/org/messages/${messageId}/retry`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["messages", conversationId] }),
  });
}
