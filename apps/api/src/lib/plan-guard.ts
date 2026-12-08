import type { Db, Tx } from "@nexo/db";
import { allows, type LimitKey, type PlanLimits, requiredPlanFor } from "@nexo/shared";
import { sql } from "drizzle-orm";
import { PlanLimitError } from "./errors.ts";

/**
 * Trava, até o fim da transação, quem conta e grava o mesmo limite da mesma organização.
 * Sem ela, pedidos simultâneos contam o mesmo total e todos passam (convites além do plano).
 * Só vale dentro de transação (advisory lock de transação do Postgres).
 */
export async function lockPlanLimit(
  tx: Db | Tx,
  organizationId: string,
  key: LimitKey,
): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`plan-limit:${key}:${organizationId}`}, 0))`,
  );
}

/** Lança `403 plan_limit` quando o plano não comporta `needed` (total desejado, ou `true`). */
export function assertPlanLimit(org: { limits: PlanLimits }, key: LimitKey, needed: number | true) {
  if (!allows(org.limits, key, needed)) throw new PlanLimitError(key, requiredPlanFor(key, needed));
}
