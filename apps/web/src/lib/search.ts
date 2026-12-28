/** Validação dos parâmetros de URL compartilhados entre telas (filtros que o Painel e os links abrem). */
import type { AppointmentStatus } from "../features/agenda/types.ts";
import type { ConversationFilter } from "../features/conversations/types.ts";
import { type DayKey, isDayKey } from "./dates.ts";

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v : undefined);
const flag = (v: unknown): true | undefined =>
  v === true || v === "1" || v === 1 || v === "true" ? true : undefined;
const day = (v: unknown): DayKey | undefined => (isDayKey(v) ? v : undefined);

export const CONVERSATION_FILTERS: ConversationFilter[] = [
  "todas",
  "minhas",
  "nao_atribuidas",
  "aguardando",
  "resolvidas",
];

export interface CaixaSearch {
  filter?: ConversationFilter;
  q?: string;
}
export function validateCaixaSearch(s: Record<string, unknown>): CaixaSearch {
  const filter = CONVERSATION_FILTERS.find((f) => f === s.filter);
  return { filter: filter && filter !== "todas" ? filter : undefined, q: str(s.q) };
}

export interface ContatosSearch {
  q?: string;
  tag?: string;
  stageId?: string;
  origin?: string;
  from?: DayKey;
  to?: DayKey;
  /** abre o formulário de novo contato */
  novo?: boolean;
}
export function validateContatosSearch(s: Record<string, unknown>): ContatosSearch {
  return {
    q: str(s.q),
    tag: str(s.tag),
    stageId: str(s.stageId),
    origin: str(s.origin),
    from: day(s.from),
    to: day(s.to),
    novo: flag(s.novo),
  };
}

export const APPOINTMENT_STATUSES: AppointmentStatus[] = [
  "pre_reservado",
  "confirmado",
  "realizado",
  "nao_compareceu",
  "cancelado",
];
export type AgendaView = "dia" | "semana" | "mes" | "lista";
export interface AgendaSearch {
  view?: AgendaView;
  date?: DayKey;
  from?: DayKey;
  to?: DayKey;
  status?: AppointmentStatus;
  professionalId?: string;
  locationId?: string;
  /** abre o formulário de novo agendamento, já com o contato e o card */
  novo?: boolean;
  contactId?: string;
  dealId?: string;
}
export function validateAgendaSearch(s: Record<string, unknown>): AgendaSearch {
  const views: AgendaView[] = ["dia", "semana", "mes", "lista"];
  return {
    view: views.find((v) => v === s.view),
    date: day(s.date),
    from: day(s.from),
    to: day(s.to),
    status: APPOINTMENT_STATUSES.find((st) => st === s.status),
    professionalId: str(s.professionalId),
    locationId: str(s.locationId),
    novo: flag(s.novo),
    contactId: str(s.contactId),
    dealId: str(s.dealId),
  };
}

export interface FunilSearch {
  pipelineId?: string;
  stageId?: string;
  /** id de usuário, `me` ou `none` */
  assignedTo?: string;
  tag?: string;
  q?: string;
  /** cards criados no período (dias inclusivos, fuso da organização) */
  from?: DayKey;
  to?: DayKey;
  /** visão do funil; ausente = kanban */
  view?: "lista";
  /** id do card aberto */
  card?: string;
}
export function validateFunilSearch(s: Record<string, unknown>): FunilSearch {
  const from = day(s.from);
  const to = day(s.to);
  return {
    pipelineId: str(s.pipelineId),
    stageId: str(s.stageId),
    assignedTo: str(s.assignedTo),
    tag: str(s.tag),
    q: str(s.q),
    from: from && to ? from : undefined,
    to: from && to ? to : undefined,
    view: s.view === "lista" ? "lista" : undefined,
    card: str(s.card),
  };
}
