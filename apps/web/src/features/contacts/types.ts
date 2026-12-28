import type { Appointment } from "../agenda/types.ts";
import type { Handoff } from "../conversations/types.ts";
import type { Temperature } from "../deals/types.ts";

/** Item de `GET /api/org/contacts` */
export interface ContactSummary {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  origin: string | null;
  tags: string[];
  avatarUrl: string | null;
  createdAt: string;
  lastMessageAt: string | null;
  deal: {
    id: string;
    pipelineId: string;
    pipelineName: string;
    stageId: string;
    stageName: string;
    stageColor: string;
  } | null;
}

export interface ContactList {
  items: ContactSummary[];
  total: number;
}

export interface ContactFilters {
  q?: string;
  tag?: string;
  stageId?: string;
  origin?: string;
  from?: string;
  to?: string;
}

/** `GET /api/org/contacts/facets`: valores em uso, para os filtros da lista */
export interface ContactFacets {
  tags: { name: string; count: number }[];
  origins: { name: string; count: number }[];
}

/** Campos fixos do módulo IA, preenchidos pelo agente (somente leitura na tela) */
export interface ContactAiFields {
  procedimento: string | null;
  unidade: string | null;
  temperatura: Temperature | null;
  statusFunil: string | null;
  handoff: Handoff | null;
  preReserva: string | null;
  optInFollowup: boolean | null;
  updatedAt: string;
}

/** `GET /api/org/contacts/:id` */
export interface ContactDetail extends ContactSummary {
  notes: string | null;
  optIn: boolean | null;
  fields: Record<string, unknown>;
  /** `null` quando a organização não tem agente ou o agente nunca falou deste contato */
  ai: ContactAiFields | null;
  conversation: {
    id: string;
    status: "aberta" | "resolvida";
    assignedTo: { id: string; name: string } | null;
    lastMessageAt: string | null;
    lastMessageText: string | null;
  } | null;
  appointments: Appointment[];
}

/** `POST /api/org/contacts` */
export interface ContactCreate {
  name: string;
  phone: string;
  email?: string | null;
  origin?: string | null;
  tags?: string[];
  notes?: string | null;
}

/** `PATCH /api/org/contacts/:id` */
export interface ContactPatch {
  name?: string;
  /** Recusado (409 phone_locked) se o contato já conversa no WhatsApp. */
  phone?: string;
  email?: string | null;
  origin?: string | null;
  tags?: string[];
  notes?: string | null;
}

export type TimelineAuthor =
  | { type: "user"; id: string; name: string }
  | { type: "agent"; id: string; name: string }
  | { type: "contact" }
  | { type: "system" };

interface TimelineBase {
  id: string;
  occurredAt: string;
  author: TimelineAuthor;
}

export type TimelineEvent =
  | (TimelineBase & {
      type: "mensagem";
      data: {
        conversationId: string;
        count: number;
        firstAt: string;
        lastAt: string;
        byAuthor: { name: string; count: number }[];
        lastText: string | null;
      };
    })
  | (TimelineBase & {
      type: "etapa";
      data: {
        pipelineName: string;
        from: { name: string; color: string } | null;
        to: { name: string; color: string };
        /** preenchido quando o card mudou de pipeline */
        fromPipelineName: string | null;
        note: string | null;
      };
    })
  | (TimelineBase & {
      type: "handoff";
      data: {
        active: boolean;
        to: string | null;
        reason: string | null;
        preReserva: string | null;
      };
    })
  | (TimelineBase & {
      type: "agendamento";
      data: {
        appointmentId: string;
        action: "criado" | "alterado" | "cancelado";
        startsAt: string;
        status: string;
        subject: string;
        locationName: string;
      };
    })
  | (TimelineBase & { type: "atribuicao"; data: { to: { id: string; name: string } | null } })
  | (TimelineBase & { type: "edicao"; data: { fields: string[] } })
  | (TimelineBase & { type: "sistema"; data: { text: string } });

export type TimelineType = TimelineEvent["type"];
