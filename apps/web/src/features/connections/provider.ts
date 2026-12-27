import type { ConnectionProvider } from "./types.ts";

/**
 * Nome do provedor como aparece na tela. A Uazapi passou a se chamar Orkesio em 07/12/2026, com a
 * mesma conta e a mesma API; no código e no banco o identificador continua `uazapi`.
 */
export const PROVIDER_LABEL: Record<ConnectionProvider, string> = {
  uazapi: "Orkesio",
  evolution: "Evolution",
  meta: "API oficial",
};
