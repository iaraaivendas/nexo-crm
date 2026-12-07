import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../lib/api.ts";
import type { Connection, ConnectionQr } from "./types.ts";

export function useConnections() {
  return useQuery({
    queryKey: ["connections"],
    queryFn: () => apiFetch<Connection[]>("/api/org/connections"),
    refetchInterval: 60_000,
  });
}

export function useConnect() {
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<ConnectionQr>(`/api/org/connections/${id}/connect`, { method: "POST" }),
  });
}

/** Renova o QR a cada 5 s enquanto a conexão está em "conectando". */
export function useConnectionQr(id: string | null) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["connection-qr", id],
    queryFn: async () => {
      const qr = await apiFetch<ConnectionQr>(`/api/org/connections/${id}/qr`);
      if (qr.status === "connected") void qc.invalidateQueries({ queryKey: ["connections"] });
      return qr;
    },
    enabled: Boolean(id),
    refetchInterval: (q) => (q.state.data?.status === "connected" ? false : 5000),
  });
}
