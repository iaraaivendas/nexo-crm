import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, qs } from "../../lib/api.ts";
import type {
  Appointment,
  AppointmentInput,
  AppointmentList,
  Location,
  LocationInput,
} from "./types.ts";

export type AppointmentParams = {
  from: string;
  to: string;
  professionalId?: string;
  locationId?: string;
  status?: string;
};

export function useAppointments(params: AppointmentParams) {
  return useQuery({
    queryKey: ["appointments", params],
    queryFn: () => apiFetch<AppointmentList>(`/api/org/appointments${qs(params)}`),
    placeholderData: (prev) => prev,
  });
}

export function useSaveAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: Partial<AppointmentInput> & { id?: string }) =>
      id
        ? apiFetch<Appointment>(`/api/org/appointments/${id}`, { method: "PATCH", json: input })
        : apiFetch<Appointment>("/api/org/appointments", { method: "POST", json: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["appointments"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      void qc.invalidateQueries({ queryKey: ["contact"] });
      void qc.invalidateQueries({ queryKey: ["timeline"] });
      void qc.invalidateQueries({ queryKey: ["deals"] });
    },
  });
}

export function useLocations() {
  return useQuery({
    queryKey: ["locations"],
    queryFn: () => apiFetch<Location[]>("/api/org/locations"),
  });
}

export function useSaveLocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: LocationInput & { id?: string }) =>
      id
        ? apiFetch<Location>(`/api/org/locations/${id}`, { method: "PATCH", json: input })
        : apiFetch<Location>("/api/org/locations", { method: "POST", json: input }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["locations"] }),
  });
}

export function useDeleteLocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/api/org/locations/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["locations"] }),
  });
}
