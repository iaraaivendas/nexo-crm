import type { MessageStatus } from "@nexo/db";
import { applyStatus } from "../../messages/status.ts";
import type { Handler } from "../types.ts";
import { messagesOf } from "./messages-upsert.ts";

/** Estados da Evolution/Baileys (nome ou número) → estado da mensagem no Nexo. */
const BY_NAME: Record<string, MessageStatus | null> = {
  ERROR: "falhou",
  PENDING: null,
  SERVER_ACK: "enviada",
  DELIVERY_ACK: "entregue",
  READ: "lida",
  PLAYED: "lida",
};
const BY_NUMBER = ["ERROR", "PENDING", "SERVER_ACK", "DELIVERY_ACK", "READ", "PLAYED"];

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : undefined;

export function mapEvolutionStatus(raw: unknown): MessageStatus | null {
  const name = typeof raw === "number" ? BY_NUMBER[raw] : typeof raw === "string" ? raw : undefined;
  return name ? (BY_NAME[name.toUpperCase()] ?? null) : null;
}

/** MESSAGES_UPDATE: estado de entrega das mensagens que saíram. */
export const handleMessagesUpdate: Handler = async (ctx) => {
  for (const item of messagesOf(ctx.payload)) {
    const data = obj(item.data);
    const id = data?.keyId ?? obj(data?.key)?.id;
    const next = mapEvolutionStatus(data?.status ?? obj(data?.update)?.status);
    if (typeof id !== "string" || !next) continue;
    await applyStatus(ctx, id, next);
  }
};
