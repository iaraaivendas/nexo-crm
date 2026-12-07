import type { MemberRole } from "../auth/types.ts";

/** Item de `GET /api/org/members` */
export interface Member {
  /** id do vínculo (membership), usado no PATCH */
  id: string;
  userId: string;
  name: string;
  email: string;
  role: MemberRole;
  active: boolean;
  createdAt: string;
}

/** Item de `GET /api/org/invitations` (só pendentes) */
export interface Invitation {
  id: string;
  email: string;
  role: MemberRole;
  status: "pending";
  expiresAt: string;
  createdAt: string;
}
