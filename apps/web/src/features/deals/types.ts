import type { AppointmentStatus } from "../agenda/types.ts";
import type { Handoff } from "../conversations/types.ts";

export type Temperature = "frio" | "morno" | "quente";

/** Campos fixos do módulo IA e outros campos livres do card */
export interface DealFields {
  procedimento?: string;
  unidade?: string;
  temperatura?: Temperature;
  /** texto do pedido de agendamento capturado pela Ana */
  pre_reserva?: string;
  [key: string]: unknown;
}

/** Item de `GET /api/org/deals` */
export interface Deal {
  id: string;
  pipelineId: string;
  stageId: string;
  title: string;
  /** em reais (R$); `null` quando não informado */
  value: number | null;
  contact: { id: string; name: string; phone: string; origin: string | null };
  conversationId: string | null;
  assignedTo: { id: string; name: string } | null;
  tags: string[];
  fields: DealFields;
  origin: "manual" | "auto" | "agent";
  aiHandling: boolean;
  handoff: Handoff | null;
  enteredStageAt: string;
  lastInteractionAt: string | null;
  nextAppointment: { id: string; startsAt: string; status: AppointmentStatus } | null;
  unread: number;
  createdAt: string;
}

export interface DealFilters {
  pipelineId: string;
  assignedTo?: string;
  tag?: string;
  stageId?: string;
  from?: string;
  to?: string;
  q?: string;
}

/** `POST /api/org/deals` */
export interface DealCreate {
  pipelineId: string;
  stageId?: string;
  contactId: string;
  title?: string;
  value?: number | null;
  assignedTo?: string | null;
  tags?: string[];
}

/** `PATCH /api/org/deals/:id` */
export interface DealPatch {
  stageId?: string;
  pipelineId?: string;
  title?: string;
  value?: number | null;
  assignedTo?: string | null;
  tags?: string[];
  /** junta com os campos atuais; `null` limpa a chave */
  fields?: Record<string, unknown>;
}
