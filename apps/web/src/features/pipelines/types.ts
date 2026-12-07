export type StageKind = "open" | "won" | "lost";

export interface Stage {
  id: string;
  name: string;
  /** chave técnica (ex.: `pre_reservado`), usada pelo mapa do agente */
  key: string;
  color: string;
  order: number;
  kind: StageKind;
  isInitial: boolean;
  /** referenciada pelo mapa de um agente: pode renomear e recolorir, não apagar */
  usedByAgent: boolean;
}

/** Item de `GET /api/org/pipelines` (inclui os arquivados, com `archivedAt`) */
export interface Pipeline {
  id: string;
  name: string;
  isDefault: boolean;
  autoCreateDeals: boolean;
  archivedAt: string | null;
  /** excede o limite do plano atual: só leitura até caber */
  readOnly: boolean;
  /** algum agente move cards neste pipeline */
  usedByAgent: boolean;
  dealCount: number;
  stages: Stage[];
}

/** `PATCH /api/org/pipelines/:id` */
export interface PipelinePatch {
  name?: string;
  isDefault?: boolean;
  autoCreateDeals?: boolean;
  archivedAt?: string | null;
}

/** Item do corpo de `PUT /api/org/pipelines/:id/stages` (sem `id` = etapa nova; ausente = removida) */
export interface StageInput {
  id?: string;
  name: string;
  key: string;
  color: string;
  order: number;
  kind: StageKind;
  isInitial: boolean;
}
