import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../lib/api.ts";
import type { GoogleCalendar, GoogleLink } from "./types.ts";

export function useGoogleLink() {
  return useQuery({ queryKey: ["google"], queryFn: () => apiFetch<GoogleLink>("/api/org/google") });
}

export function useGoogleCalendars(enabled: boolean) {
  return useQuery({
    queryKey: ["google-calendars"],
    queryFn: () => apiFetch<GoogleCalendar[]>("/api/org/google/calendars"),
    enabled,
  });
}

export function useConnectGoogle() {
  return useMutation({
    mutationFn: () => apiFetch<{ url: string }>("/api/org/google/connect"),
  });
}

export function useChooseCalendar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (calendarId: string) =>
      apiFetch<GoogleLink>("/api/org/google", { method: "PATCH", json: { calendarId } }),
    onSuccess: (g) => qc.setQueryData(["google"], g),
  });
}

export function useDisconnectGoogle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch("/api/org/google", { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["google"] });
      qc.removeQueries({ queryKey: ["google-calendars"] });
    },
  });
}
