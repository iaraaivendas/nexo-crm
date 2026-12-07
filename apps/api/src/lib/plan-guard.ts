import { allows, type LimitKey, type PlanLimits, requiredPlanFor } from "@nexo/shared";
import { PlanLimitError } from "./errors.ts";

/** Lança `403 plan_limit` quando o plano não comporta `needed` (total desejado, ou `true`). */
export function assertPlanLimit(org: { limits: PlanLimits }, key: LimitKey, needed: number | true) {
  if (!allows(org.limits, key, needed)) throw new PlanLimitError(key, requiredPlanFor(key, needed));
}
