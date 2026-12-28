import type { Plan, PlanLimits } from "@nexo/shared";
import type { Agent } from "../agents/types.ts";
import type { Connection, ConnectionStatus } from "../connections/types.ts";
import type { Member } from "../members/types.ts";

/** Item de `GET /api/superadmin/organizations` */
export interface OrgSummary {
  id: string;
  name: string;
  slug: string;
  plan: Plan;
  timezone: string;
  createdAt: string;
  membersCount: number;
  /** pior estado entre as conexões; `null` sem conexão cadastrada */
  connectionStatus: ConnectionStatus | null;
  connectionPhone: string | null;
  lastEventAt: string | null;
  /** eventos com erro nas últimas 24 h */
  errorsLast24h: number;
}

/** `GET /api/superadmin/organizations/:id` */
export interface OrgDetail extends OrgSummary {
  limits: PlanLimits;
  limitOverrides: Partial<PlanLimits>;
  connections: Connection[];
  members: Member[];
  agents: Agent[];
  /** funis ativos com as etapas (chave e nome), para montar o mapa do agente */
  pipelines: OrgPipeline[];
}

export interface OrgPipeline {
  id: string;
  name: string;
  stages: { key: string; name: string }[];
}

/** `POST /api/superadmin/organizations` */
export interface OrgCreate {
  name: string;
  slug: string;
  timezone: string;
  plan: Plan;
  adminEmail: string;
}

/** `PATCH /api/superadmin/organizations/:id` */
export interface OrgPatch {
  plan?: Plan;
  limitOverrides?: Partial<PlanLimits>;
}

/**
 * `POST /api/superadmin/organizations/:id/connections`: sem `provider` vale a Evolution. Na Uazapi,
 * `create` cria a instância e `link` vincula uma que já existe, com o token dela (vai só neste
 * envio e nunca volta nas respostas).
 */
export type ConnectionLink =
  | { provider?: "evolution"; instanceName: string; mode: "link" | "create" }
  | { provider: "uazapi"; instanceName: string; mode: "create" }
  | { provider: "uazapi"; instanceName: string; mode: "link"; token: string };

export interface WebhookEventRow {
  id: string;
  source: "evolution" | "agent_api" | "uazapi";
  organization: { id: string; name: string } | null;
  event: string;
  /** instância da Evolution ou da Uazapi, ou nome do agente */
  origin: string;
  receivedAt: string;
  processedAt: string | null;
  error: string | null;
}

/** `GET /api/superadmin/health` */
export interface Health {
  /** últimos 200 eventos com erro, mais novos primeiro */
  events: WebhookEventRow[];
  connections: {
    organization: { id: string; name: string };
    instanceName: string;
    status: ConnectionStatus;
    lastEventAt: string | null;
  }[];
  googleLinks: {
    organization: { id: string; name: string };
    userName: string;
    lastSyncAt: string | null;
    lastError: string | null;
  }[];
  /** eventos ainda sem processar há mais de `olderThanMinutes` min: job perdido ou worker parado */
  pendingEvents: { olderThanMinutes: number; count: number; oldestReceivedAt: string | null };
}
