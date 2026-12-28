import { PROVIDER_LABEL } from "../../features/connections/provider.ts";
import type { ConnectionProvider } from "../../features/connections/types.ts";

/** Chip com o provedor do WhatsApp da conexão ("Orkesio", "Evolution" ou "API oficial"). */
export function ProviderChip({ provider }: { provider: ConnectionProvider }) {
  return <span className="chip chip-mute">{PROVIDER_LABEL[provider]}</span>;
}
