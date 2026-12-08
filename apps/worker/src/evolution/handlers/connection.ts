import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import type { Handler } from "../types.ts";

/** Estado da Evolution (webhook CONNECTION_UPDATE e connectionState) → estado no CRM. */
export const CONNECTION_STATUS: Record<string, schema.ConnectionStatus> = {
  open: "connected",
  close: "disconnected",
  connecting: "connecting",
};

export const handleConnectionUpdate: Handler = async ({ tx, connection, payload, emit }) => {
  const data = (payload.data ?? {}) as { state?: string; wuid?: string; profileName?: string };
  const status = CONNECTION_STATUS[data.state ?? ""];
  if (!status) return;
  const phone = data.wuid ? `+${data.wuid.split("@")[0]?.replace(/\D/g, "")}` : undefined;
  await tx
    .update(schema.whatsappConnections)
    .set({
      status,
      ...(phone && { phone }),
      ...(data.profileName && { profileName: data.profileName }),
    })
    .where(eq(schema.whatsappConnections.id, connection.id));
  if (status !== connection.status) {
    emit({ type: "connection.updated", connectionId: connection.id, state: status });
  }
};

export const handleQrcodeUpdated: Handler = async ({ tx, connection, emit }) => {
  if (connection.status === "connecting") return;
  await tx
    .update(schema.whatsappConnections)
    .set({ status: "connecting" })
    .where(eq(schema.whatsappConnections.id, connection.id));
  emit({ type: "connection.updated", connectionId: connection.id, state: "connecting" });
};
