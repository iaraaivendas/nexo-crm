import { sql } from "drizzle-orm";
import type { Db } from "./client.ts";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Executa `fn` numa transação com `app.organization_id` definido: as policies de RLS
 * só deixam ver e gravar linhas dessa organização.
 */
export function withOrg<T>(db: Db, organizationId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!organizationId) throw new Error("withOrg exige organizationId");
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.organization_id', ${organizationId}, true)`);
    return fn(tx);
  });
}

/** Ignora o RLS (superadmin, worker resolvendo a organização). Use só onde for necessário. */
export function withSuperadmin<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.bypass_rls', 'on', true)`);
    return fn(tx);
  });
}
