export interface ApiKey {
  id: string;
  /** 12 primeiros caracteres da chave, para reconhecer */
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

/** Item de `GET /api/org/agents` e de `GET /api/superadmin/organizations/:id/agents` */
export interface Agent {
  id: string;
  name: string;
  pipeline: { id: string; name: string };
  /** `status_funil` → `stage.key` */
  stageMap: Record<string, string>;
  /** campo do evento → campo do card */
  fieldMap: Record<string, string>;
  active: boolean;
  lastEventAt: string | null;
  lastError: string | null;
  keys: ApiKey[];
}

/** `POST /api/superadmin/organizations/:id/agents` */
export interface AgentCreate {
  name: string;
  pipelineId: string;
  stageMap: Record<string, string>;
  fieldMap: Record<string, string>;
}

/** `POST /api/superadmin/organizations/:id/agents/:agentId/keys`: `plain` aparece só nesta resposta */
export interface CreatedApiKey {
  id: string;
  prefix: string;
  plain: string;
}
