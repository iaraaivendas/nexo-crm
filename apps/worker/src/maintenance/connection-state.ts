import * as schema from "@nexo/db";
import { type Cipher, type Db, withOrg, withSuperadmin } from "@nexo/db";
import { type EvolutionClient, EvolutionError } from "@nexo/evolution";
import { type UazapiClient, UazapiError } from "@nexo/uazapi";
import { and, eq } from "drizzle-orm";
import { CONNECTION_STATUS } from "../evolution/handlers/connection.ts";
import type { Publish } from "../evolution/types.ts";
import { mapUazapiConnectionStatus } from "../uazapi/handlers.ts";

type Status = schema.ConnectionStatus;

export interface ConnectionStateDeps {
  db: Db;
  publish: Publish;
  /** Decifra o token da instância e o segredo do aviso da Uazapi. */
  cipher: Cipher;
  evolution: Pick<EvolutionClient, "getConnectionState"> | null;
  uazapi: Pick<UazapiClient, "getStatus" | "getWebhook" | "setWebhook"> | null;
  /** URL do aviso de uma conexão da Uazapi, ou `null` quando o worker não conhece a base pública. */
  webhookUrl: (connectionId: string, secret: string) => string | null;
}

/** Motivo de uma falha para o log, sem mensagem nem corpo (podem trazer token ou a URL do aviso). */
function reasonOf(error: unknown): string {
  if (error instanceof UazapiError)
    return `Uazapi ${error.status}${error.code ? ` ${error.code}` : ""}`;
  return error instanceof Error ? error.name : "erro desconhecido";
}

/** Texto decifrado, ou `null` se não puder ser lido (chave trocada, dado corrompido). */
function decryptOrNull(cipher: Cipher, value: string | null): string | null {
  if (!value) return null;
  try {
    return cipher.decrypt(value);
  } catch {
    return null;
  }
}

/** Estado da Evolution; `undefined` quando ela não respondeu (fora do ar não muda nada). */
async function evolutionState(
  evolution: NonNullable<ConnectionStateDeps["evolution"]>,
  instanceName: string,
): Promise<Status | undefined> {
  try {
    return CONNECTION_STATUS[await evolution.getConnectionState(instanceName)];
  } catch (error) {
    if (error instanceof EvolutionError && error.status === 404) return "disconnected";
    console.error(`[worker] não conferiu o estado de ${instanceName}`, error);
    return undefined;
  }
}

/**
 * Estado da Uazapi, e o token para o próximo passo (o aviso). 401 e 404 (token recusado ou
 * instância apagada) contam como desconectada e sem token: não há mais o que conferir. Uazapi
 * fora do ar, ou credencial que não se lê, não muda nada.
 */
async function uazapiState(
  deps: ConnectionStateDeps & { uazapi: NonNullable<ConnectionStateDeps["uazapi"]> },
  c: { instanceName: string; credentialsEncrypted: string | null },
): Promise<{ status: Status | undefined; token: string | null }> {
  const token = decryptOrNull(deps.cipher, c.credentialsEncrypted);
  if (!token) {
    console.error(`[worker] sem token legível para conferir ${c.instanceName}`);
    return { status: undefined, token: null };
  }
  try {
    const live = await deps.uazapi.getStatus(token);
    return { status: mapUazapiConnectionStatus(live.state) ?? undefined, token };
  } catch (error) {
    if (error instanceof UazapiError && (error.status === 401 || error.status === 404)) {
      return { status: "disconnected", token: null };
    }
    console.error(`[worker] não conferiu o estado de ${c.instanceName}: ${reasonOf(error)}`);
    return { status: undefined, token: null };
  }
}

/**
 * A Uazapi desliga o aviso depois de 24 h de falhas seguidas. Se ele está desligado ou aponta
 * para outra URL, liga de novo com a URL desta conexão. Nunca registra a URL: ela leva o segredo.
 */
async function ensureWebhook(
  deps: ConnectionStateDeps & { uazapi: NonNullable<ConnectionStateDeps["uazapi"]> },
  c: { id: string; instanceName: string; webhookSecretEncrypted: string | null },
  token: string,
) {
  const secret = decryptOrNull(deps.cipher, c.webhookSecretEncrypted);
  const expected = secret ? deps.webhookUrl(c.id, secret) : null;
  if (!expected) return;
  try {
    const current = await deps.uazapi.getWebhook(token);
    if (current.enabled && current.url === expected) return;
    await deps.uazapi.setWebhook(token, expected);
    console.log(`[worker] webhook religado: ${c.instanceName}`);
  } catch (error) {
    console.error(`[worker] não conferiu o webhook de ${c.instanceName}: ${reasonOf(error)}`);
  }
}

/**
 * Confere no provedor o estado de cada conexão e corrige o do CRM quando diferem: o aviso
 * "WhatsApp desconectado" não depende só de o aviso de conexão chegar (a API pode estar
 * reiniciando num deploy). Provedor fora do ar não muda nada; instância inexistente (404)
 * conta como desconectada. Cada conexão vai só ao seu provedor, e a da Meta é pulada.
 *
 * Na Uazapi, a conferência também religa o aviso (webhook) que ela tenha desligado.
 */
export async function checkConnectionStates(deps: ConnectionStateDeps): Promise<number> {
  const conn = schema.whatsappConnections;
  const connections = await withSuperadmin(deps.db, (tx) =>
    tx
      .select({
        id: conn.id,
        organizationId: conn.organizationId,
        instanceName: conn.instanceName,
        status: conn.status,
        provider: conn.provider,
        credentialsEncrypted: conn.credentialsEncrypted,
        webhookSecretEncrypted: conn.webhookSecretEncrypted,
      })
      .from(conn),
  );
  let changed = 0;
  for (const c of connections) {
    let status: Status | undefined;
    if (c.provider === "evolution" && deps.evolution) {
      status = await evolutionState(deps.evolution, c.instanceName);
    } else if (c.provider === "uazapi" && deps.uazapi) {
      const uazapi = { ...deps, uazapi: deps.uazapi };
      const state = await uazapiState(uazapi, c);
      status = state.status;
      if (state.token) await ensureWebhook(uazapi, c, state.token);
    } else {
      continue; // Meta, ou provedor que este worker não tem configurado
    }
    if (!status || status === c.status) continue;
    // Só troca se ninguém mudou no meio (um aviso de conexão que chegou agora vale mais).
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
