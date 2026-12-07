import type { Appointment, AppointmentStatus } from "../agenda/types.ts";
import type { StageKind } from "../pipelines/types.ts";

/** Valor do período e do período anterior de mesma duração. */
export interface Metric {
  value: number | null;
  previous: number | null;
  /** `(value - previous) / previous`; `null` quando não há base de comparação */
  delta: number | null;
}

export interface DashboardFilters {
  /** ISO 8601, início inclusivo */
  from: string;
  /** ISO 8601, fim exclusivo */
  to: string;
  pipelineId?: string;
  locationId?: string;
}

export interface FunnelStage {
  stageId: string;
  stageKey: string;
  name: string;
  color: string;
  kind: StageKind;
  /** cards que entraram na etapa no período */
  entered: number;
  /** cards que saíram da etapa no período */
  exited: number;
  /** cards na etapa agora */
  now: number;
  /** `entered / entered da etapa anterior` (0–1); `null` na primeira etapa e nas laterais */
  conversionFromPrevious: number | null;
  /** tempo médio que os cards ficaram na etapa (segundos) */
  avgTimeInStageSec: number | null;
}

/** `GET /api/org/dashboard?from&to&pipelineId&locationId` */
export interface Dashboard {
  period: { from: string; to: string };
  previous: { from: string; to: string };
  pipeline: { id: string; name: string } | null;
  cards: {
    newContacts: Metric;
    openConversations: Metric & { unassigned: number };
    awaitingHuman: Metric;
    firstResponseMedianSec: Metric;
    humanAfterHandoffMedianSec: Metric & { handoffs: number };
    appointments: Metric & { confirmed: number };
    /** realizados ÷ (realizados + não compareceu), 0–1 */
    attendanceRate: Metric & { noShow: number };
    /** soma em R$ dos cards que entraram em etapa de ganho */
    wonValue: Metric & { count: number };
  };
  funnel: FunnelStage[];
  leadsPerDay: { date: string; count: number }[];
  /** `week` = segunda-feira da semana (YYYY-MM-DD) */
  messagesByAuthorWeekly: { week: string; agent: number; humans: number }[];
  appointmentsByStatus: { status: AppointmentStatus; count: number }[];
  appointmentsByLocation: { locationId: string; name: string; count: number }[];
  /** hoje e amanhã, no fuso da organização */
  upcomingAppointments: Appointment[];
  awaitingHumanList: {
    conversationId: string;
    contact: { id: string; name: string };
    lastMessageText: string | null;
    waitingSince: string;
  }[];
}
