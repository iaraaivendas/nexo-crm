export type AppointmentStatus =
  | "pre_reservado"
  | "confirmado"
  | "realizado"
  | "nao_compareceu"
  | "cancelado";

export type SyncStatus = "ok" | "pendente" | "erro";

export interface Appointment {
  id: string;
  contact: { id: string; name: string; phone: string };
  dealId: string | null;
  professional: { id: string; name: string };
  location: { id: string; name: string };
  startsAt: string;
  endsAt: string;
  durationMin: number;
  subject: string;
  notes: string | null;
  status: AppointmentStatus;
  /** `null` quando o profissional não conectou o Google */
  sync: { status: SyncStatus; error: string | null } | null;
}

/** Evento do Google do profissional: bloco cinza, só leitura */
export interface GoogleBlock {
  id: string;
  professionalId: string;
  start: string;
  end: string;
  title: string;
}

/** `GET /api/org/appointments?from&to&professionalId&locationId&status` */
export interface AppointmentList {
  items: Appointment[];
  googleBlocks: GoogleBlock[];
}

/** `POST /api/org/appointments` e `PATCH /api/org/appointments/:id` (parcial) */
export interface AppointmentInput {
  contactId: string;
  dealId?: string | null;
  professionalId: string;
  locationId: string;
  startsAt: string;
  durationMin: number;
  subject: string;
  notes?: string | null;
  status: AppointmentStatus;
  /** reenviado como `true` depois do `409 fora_do_horario`, quando a pessoa confirma o aviso */
  confirmOutsideHours?: boolean;
}

export interface TimeRange {
  /** "HH:mm" */
  start: string;
  end: string;
}

/** Item de `GET /api/org/locations` */
export interface Location {
  id: string;
  name: string;
  address: string | null;
  /** chave = dia da semana (0 = domingo … 6 = sábado); dia sem chave ou vazio = fechado */
  openingHours: Partial<Record<"0" | "1" | "2" | "3" | "4" | "5" | "6", TimeRange[]>>;
}

export type LocationInput = Omit<Location, "id">;
