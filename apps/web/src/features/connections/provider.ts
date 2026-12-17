import type { ConnectionProvider } from "./types.ts";

/** Nome do provedor como aparece no chip de cada conexão. */
export const PROVIDER_LABEL: Record<ConnectionProvider, string> = {
  uazapi: "Uazapi",
  evolution: "Evolution",
  meta: "API oficial",
};
