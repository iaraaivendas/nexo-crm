export type Plan = "essencial" | "profissional" | "premium";

export type LimitKey =
  | "pipelines"
  | "stagesPerPipeline"
  | "users"
  | "whatsappConnections"
  | "agentApi"
  | "iaModule";

export interface PlanLimits {
  /** `null` = ilimitado (até PIPELINES_HARD_CAP). */
  pipelines: number | null;
  stagesPerPipeline: number;
  users: number;
  whatsappConnections: number;
  agentApi: boolean;
  iaModule: boolean;
}

export const PLANS: readonly Plan[] = ["essencial", "profissional", "premium"];

export const PIPELINES_HARD_CAP = 30;

export const PLAN_LABELS: Record<Plan, string> = {
  essencial: "Essencial",
  profissional: "Profissional",
  premium: "Premium",
};

export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  essencial: {
    pipelines: 2,
    stagesPerPipeline: 12,
    users: 2,
    whatsappConnections: 1,
    agentApi: false,
    iaModule: false,
  },
  profissional: {
    pipelines: 5,
    stagesPerPipeline: 20,
    users: 5,
    whatsappConnections: 3,
    agentApi: true,
    iaModule: false,
  },
  premium: {
    pipelines: null,
    stagesPerPipeline: 30,
    users: 10,
    whatsappConnections: 5,
    agentApi: true,
    iaModule: true,
  },
};

export function resolveLimits(plan: Plan, overrides?: Partial<PlanLimits> | null): PlanLimits {
  return { ...PLAN_LIMITS[plan], ...(overrides ?? {}) };
}

/** Diz se `limits` comporta `needed` (quantidade total desejada, ou `true` para recurso). */
export function allows(limits: PlanLimits, key: LimitKey, needed: number | true): boolean {
  const value = limits[key];
  if (typeof value === "boolean") return value;
  if (needed === true) return true;
  if (value === null) return needed <= PIPELINES_HARD_CAP;
  return needed <= value;
}

/** Menor plano que atende; `null` quando nenhum atende. */
export function requiredPlanFor(key: LimitKey, needed: number | true): Plan | null {
  return PLANS.find((plan) => allows(PLAN_LIMITS[plan], key, needed)) ?? null;
}
