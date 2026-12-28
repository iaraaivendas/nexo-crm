import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../lib/api.ts";
import type { Agent, AgentCreate, CreatedApiKey } from "../agents/types.ts";
import { meQuery } from "../auth/api.ts";
import type { Connection } from "../connections/types.ts";
import type {
  ConnectionLink,
  Health,
  OrgCreate,
  OrgDetail,
  OrgPatch,
  OrgSummary,
} from "./types.ts";

export function useOrganizations() {
  return useQuery({
    queryKey: ["superadmin", "orgs"],
    queryFn: () => apiFetch<OrgSummary[]>("/api/superadmin/organizations"),
  });
}

export function useOrganizationDetail(id: string) {
  return useQuery({
    queryKey: ["superadmin", "org", id],
    queryFn: () => apiFetch<OrgDetail>(`/api/superadmin/organizations/${id}`),
  });
}

function useInvalidateSuperadmin() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ["superadmin"] });
}

export function useCreateOrganization() {
  const done = useInvalidateSuperadmin();
  return useMutation({
    mutationFn: (input: OrgCreate) =>
      apiFetch<OrgSummary>("/api/superadmin/organizations", { method: "POST", json: input }),
    onSuccess: done,
  });
}

export function useUpdateOrganizationPlan(id: string) {
  const done = useInvalidateSuperadmin();
  return useMutation({
    mutationFn: (patch: OrgPatch) =>
      apiFetch<OrgDetail>(`/api/superadmin/organizations/${id}`, { method: "PATCH", json: patch }),
    onSuccess: done,
  });
}

export function useEnterOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/superadmin/organizations/${id}/enter`, { method: "POST" }),
    onSuccess: async () => {
      const me = qc.getQueryData(["me"]);
      qc.removeQueries();
      if (me) qc.setQueryData(["me"], me);
      // busca o /api/me com a organização nova antes de navegar (invalidate não refaz
      // uma consulta que acabou de ser recriada sem observadores)
      await qc.fetchQuery({ ...meQuery, staleTime: 0 });
    },
  });
}

export function useLinkConnection(orgId: string) {
  const done = useInvalidateSuperadmin();
  return useMutation({
    mutationFn: (input: ConnectionLink) =>
      apiFetch<Connection>(`/api/superadmin/organizations/${orgId}/connections`, {
        method: "POST",
        json: input,
      }),
    onSuccess: done,
  });
}

export function useCreateAgent(orgId: string) {
  const done = useInvalidateSuperadmin();
  return useMutation({
    mutationFn: (input: AgentCreate) =>
      apiFetch<Agent>(`/api/superadmin/organizations/${orgId}/agents`, {
        method: "POST",
        json: input,
      }),
    onSuccess: done,
  });
}

export function useCreateApiKey(orgId: string) {
  const done = useInvalidateSuperadmin();
  return useMutation({
    mutationFn: (agentId: string) =>
      apiFetch<CreatedApiKey>(`/api/superadmin/organizations/${orgId}/agents/${agentId}/keys`, {
        method: "POST",
      }),
    onSuccess: done,
  });
}

/** Endereço do webhook do n8n que recebe "conversa assumida/devolvida" (só https). */
export function useUpdateAgentWebhook(orgId: string) {
  const done = useInvalidateSuperadmin();
  return useMutation({
    mutationFn: ({ agentId, webhookUrl }: { agentId: string; webhookUrl: string | null }) =>
      apiFetch<Agent>(`/api/superadmin/organizations/${orgId}/agents/${agentId}`, {
        method: "PATCH",
        json: { webhookUrl },
      }),
    onSuccess: done,
  });
}

/** Gera (ou troca) o segredo do webhook; o texto só vem nesta resposta. */
export function useGenerateWebhookSecret(orgId: string) {
  const done = useInvalidateSuperadmin();
  return useMutation({
    mutationFn: (agentId: string) =>
      apiFetch<{ secret: string }>(
        `/api/superadmin/organizations/${orgId}/agents/${agentId}/webhook-secret`,
        { method: "POST" },
      ),
    onSuccess: done,
  });
}

/** "Testar ligação": evento teste, sem mexer em contato. */
export function useTestAgentWebhook(orgId: string) {
  return useMutation({
    mutationFn: (agentId: string) =>
      apiFetch<{ ok: true } | { ok: false; error: string }>(
        `/api/superadmin/organizations/${orgId}/agents/${agentId}/webhook-test`,
        { method: "POST" },
      ),
  });
}

export function useRevokeApiKey(orgId: string) {
  const done = useInvalidateSuperadmin();
  return useMutation({
    mutationFn: ({ agentId, keyId }: { agentId: string; keyId: string }) =>
      apiFetch(`/api/superadmin/organizations/${orgId}/agents/${agentId}/keys/${keyId}`, {
        method: "DELETE",
      }),
    onSuccess: done,
  });
}

export function useHealth() {
  return useQuery({
    queryKey: ["superadmin", "health"],
    queryFn: () => apiFetch<Health>("/api/superadmin/health"),
    refetchInterval: 30_000,
  });
}

export function useReprocessEvent() {
  const done = useInvalidateSuperadmin();
  return useMutation({
    mutationFn: (eventId: string) =>
      apiFetch(`/api/superadmin/health/reprocess/${eventId}`, { method: "POST" }),
    onSuccess: done,
  });
}
