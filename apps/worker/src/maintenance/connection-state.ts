import * as schema from "@nexo/db";
import { type Db, withOrg, withSuperadmin } from "@nexo/db";
import { type EvolutionClient, EvolutionError } from "@nexo/evolution";
import { and, eq } from "drizzle-orm";
import { CONNECTION_STATUS } from "../evolution/handlers/connection.ts";
import type { Publish } from "../evolution/types.ts";

/**
 * Confere na Evolution o estado de cada conexão e corrige o do CRM quando diferem: o aviso
 * "WhatsApp desconectado" não depende só de o CONNECTION_UPDATE chegar (a API pode estar
 * reiniciando num deploy). Evolution fora do ar não muda nada; instância inexistente (404)
 * conta como desconectada.
 */
export async function checkConnectionStates(deps: {
  db: Db;
  evolution: Pick<EvolutionClient, "getConnectionState">;
  publish: Publish;
}): Promise<number> {
  const conn = schema.whatsappConnections;
  const connections = await withSuperadmin(deps.db, (tx) =>
    tx
      .select({
        id: conn.id,
        organizationId: conn.organizationId,
        instanceName: conn.instanceName,
        status: conn.status,
      })
      .from(conn),
  );
  let changed = 0;
  for (const c of connections) {
    let status: schema.ConnectionStatus | undefined;
    try {
      status = CONNECTION_STATUS[await deps.evolution.getConnectionState(c.instanceName)];
    } catch (error) {
      if (error instanceof EvolutionError && error.status === 404) status = "disconnected";
      else console.error(`[worker] não conferiu o estado de ${c.instanceName}`, error);
    }
    if (!status || status === c.status) continue;
    // Só troca se ninguém mudou no meio (um CONNECTION_UPDATE que chegou agora vale mais).
    const updated = await withOrg(deps.db, c.organizationId, (tx) =>
      tx
        .update(conn)
        .set({ status })
        .where(and(eq(conn.id, c.id), eq(conn.status, c.status)))
        .returning({ id: conn.id }),
    );
    if (updated.length === 0) continue;
    changed += 1;
    try {
      await deps.publish(c.organizationId, {
        type: "connection.updated",
        connectionId: c.id,
        state: status,
      });
    } catch (error) {
      console.error(`[worker] conexão ${c.id} atualizada, mas não avisou a tela`, error);
    }
  }
  return changed;
}
