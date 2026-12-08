import type { Plan, PlanLimits } from "@nexo/shared";

export type PlatformRole = "superadmin" | "user";
export type MemberRole = "admin" | "usuario";

export interface MeUser {
  id: string;
  name: string;
  email: string;
  role: PlatformRole;
  /** App autenticador confirmado (o superadmin precisa dele para usar o Nexo). */
  twoFactorEnabled: boolean;
}

export interface MeOrganization {
  id: string;
  name: string;
  slug: string;
  plan: Plan;
  limits: PlanLimits;
  timezone: string;
  logoUrl: string | null;
}

/** `GET /api/me` */
export interface Me {
  user: MeUser;
  organization: MeOrganization | null;
  membership: { role: MemberRole } | null;
}

/** `GET /api/invitations/:id` (público) */
export interface InvitationPreview {
  id: string;
  email: string;
  organizationName: string;
  role: MemberRole;
  status: "pending" | "accepted" | "rejected" | "canceled";
  expiresAt: string;
}
