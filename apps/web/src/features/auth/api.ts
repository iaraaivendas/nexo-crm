import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, apiFetch } from "../../lib/api.ts";
import { setTimeZone } from "../../lib/format.ts";
import type { InvitationPreview, Me } from "./types.ts";

/** Quem está logado; `null` quando a sessão não existe (401). */
export async function fetchMeOrNull(): Promise<Me | null> {
  try {
    const me = await apiFetch<Me>("/api/me");
    setTimeZone(me.organization?.timezone);
    return me;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  }
}

export const meQuery = {
  queryKey: ["me"] as const,
  queryFn: fetchMeOrNull,
  staleTime: 60_000,
};

export function useMe() {
  return useQuery(meQuery);
}

/** `useMe()` dentro do layout autenticado, onde o usuário já foi carregado. */
export function useSession() {
  const { data } = useMe();
  if (!data) throw new Error("useSession fora do layout autenticado");
  const isAdmin = data.membership?.role === "admin";
  return { ...data, isAdmin, isSuperadmin: data.user.role === "superadmin" };
}

/** Resposta do login: `twoFactorRedirect` quando falta o código do app (ainda sem sessão). */
export interface SignInResult {
  twoFactorRedirect?: boolean;
}

export function useSignIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string }) =>
      apiFetch<SignInResult | null>("/api/auth/sign-in/email", { method: "POST", json: input }),
    onSuccess: async (data) => {
      // com o segundo fator pendente ainda não há sessão: o `me` só recarrega depois do código
      if (data?.twoFactorRedirect) return;
      qc.removeQueries();
      await qc.fetchQuery(meQuery);
    },
  });
}

/** Confirma o código do app (`totp`) ou um código reserva (`backup`), no login ou no cadastro. */
export function useVerifyTwoFactor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ code, kind }: { code: string; kind: "totp" | "backup" }) =>
      apiFetch(
        kind === "totp"
          ? "/api/auth/two-factor/verify-totp"
          : "/api/auth/two-factor/verify-backup-code",
        { method: "POST", json: { code } },
      ),
    onSuccess: async () => {
      qc.removeQueries();
      await qc.fetchQuery(meQuery);
    },
  });
}

/** Começa o cadastro do app autenticador: confere a senha e devolve o QR e os códigos reserva. */
export function useEnableTwoFactor() {
  return useMutation({
    mutationFn: (password: string) =>
      apiFetch<{ totpURI: string; backupCodes: string[] }>("/api/auth/two-factor/enable", {
        method: "POST",
        json: { password },
      }),
  });
}

export function useSignOut() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch("/api/auth/sign-out", { method: "POST", json: {} }),
    onSettled: () => {
      qc.clear();
    },
  });
}

export function useRequestPasswordReset() {
  return useMutation({
    mutationFn: (email: string) =>
      apiFetch("/api/auth/request-password-reset", {
        method: "POST",
        json: { email, redirectTo: `${window.location.origin}/recuperar-senha` },
      }),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: (input: { token: string; newPassword: string }) =>
      apiFetch("/api/auth/reset-password", { method: "POST", json: input }),
  });
}

export function useInvitation(id: string) {
  return useQuery({
    queryKey: ["invitation", id],
    queryFn: () => apiFetch<InvitationPreview>(`/api/invitations/${encodeURIComponent(id)}`),
  });
}

/** Aceita o convite: cria a conta (nome + senha) ou entra, e então aceita. */
export function useAcceptInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      invitationId: string;
      email: string;
      name: string;
      password: string;
      mode: "sign-up" | "sign-in";
    }) => {
      if (input.mode === "sign-up") {
        await apiFetch("/api/auth/sign-up/email", {
          method: "POST",
          json: { name: input.name, email: input.email, password: input.password },
        });
      } else {
        await apiFetch("/api/auth/sign-in/email", {
          method: "POST",
          json: { email: input.email, password: input.password },
        });
      }
      await apiFetch("/api/auth/organization/accept-invitation", {
        method: "POST",
        json: { invitationId: input.invitationId },
      });
    },
    onSuccess: async () => {
      qc.removeQueries();
      await qc.fetchQuery(meQuery);
    },
  });
}
