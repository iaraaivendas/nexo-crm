export type StageKind = "open" | "won" | "lost";

export interface Stage {
  id: string;
  key: string;
  name: string;
  color: string;
  kind: StageKind;
  isInitial: boolean;
}

export interface Pipeline {
  id: string;
  name: string;
  isDefault: boolean;
  /** Agente de IA ligado a este funil (F6), quando houver. */
  agentName: string | null;
  stages: Stage[];
}

export interface Member {
  id: string;
  name: string;
}

export type Temperatura = "fria" | "morna" | "quente";

export interface DealFields {
  procedimento?: string;
  unidade?: string;
  temperatura?: Temperatura;
  observacoes?: string;
}

export interface Handoff {
  ativo: boolean;
  destino: string;
  motivo: string;
}

export interface TimelineEntry {
  id: string;
  at: string;
  /** `user:<id>`, `agent:ana` ou `system`. */
  author: string;
  text: string;
  stageId?: string;
}

export interface Deal {
  id: string;
  pipelineId: string;
  stageId: string;
  title: string;
  contactName: string;
  phone: string;
  value: number | null;
  assignedTo: string | null;
  tags: string[];
  fields: DealFields;
  origin: "manual" | "auto" | "agent";
  aiHandling: boolean;
  handoff: Handoff | null;
  dueAt: string | null;
  enteredStageAt: string;
  lastInteractionAt: string;
  createdAt: string;
  history: TimelineEntry[];
  /** Contato do card no Nexo (abre a Agenda já com ele). */
  contactId?: string;
  /** O contato já conversa no WhatsApp: o telefone é o da conversa e não muda no card. */
  phoneLocked?: boolean;
  /** Pedido de pré-reserva que a Ana anotou e ainda não virou agendamento. */
  preReserva?: string | null;
}

export type FunilView = "kanban" | "lista";

export interface DealFilters {
  query: string;
  assignedTo: string | null;
  tag: string | null;
}
