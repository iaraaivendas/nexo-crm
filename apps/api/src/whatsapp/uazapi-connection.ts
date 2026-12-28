import { UazapiError, type UazapiStatus } from "@nexo/uazapi";

/** A Uazapi recusou o token (401) ou não conhece a instância (404): token errado ou instância apagada. */
export function isInstanceRefused(error: unknown): boolean {
  return error instanceof UazapiError && (error.status === 401 || error.status === 404);
}

/** Instância com o WhatsApp ligado, segundo o `instance.status` da Uazapi (como o worker lê). */
export function isConnected(status: UazapiStatus): boolean {
  return status.state === "connected";
}

/** Número da instância no mesmo formato da Evolution e do worker: `+` e só os dígitos. */
export function phoneOf(status: UazapiStatus): string | null {
  const digits = status.phone?.replace(/\D/g, "") ?? "";
  return digits ? `+${digits}` : null;
}
