import type { Plan, PlanLimits } from "@nexo/shared";

/** `GET /api/org` */
export interface Organization {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  timezone: string;
  plan: Plan;
  limits: PlanLimits;
}

/** `PATCH /api/org` (admin) */
export interface OrganizationPatch {
  name?: string;
  timezone?: string;
}
