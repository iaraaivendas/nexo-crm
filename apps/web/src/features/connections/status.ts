import type { Connection, ConnectionStatus } from "./types.ts";

/** Fora do ar: enquanto não está `connected` (desconectado ou aguardando o QR), nada sai nem chega. */
export function isConnectionDown(status: ConnectionStatus | null | undefined): boolean {
  return Boolean(status) && status !== "connected";
}

/**
 * Número que já funcionou (tem telefone), não está só leitura e está fora do ar: o que a faixa
 * fixa avisa. O desconectado vem antes do que está conectando.
 */
export function downConnection(list: readonly Connection[] | undefined): Connection | undefined {
  const down = (list ?? []).filter((c) => c.phone && !c.readOnly && isConnectionDown(c.status));
  return down.find((c) => c.status === "disconnected") ?? down[0];
}
