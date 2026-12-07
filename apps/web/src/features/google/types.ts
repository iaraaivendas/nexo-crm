/** `GET /api/org/google` (conta Google do usuário logado) */
export interface GoogleLink {
  connected: boolean;
  email: string | null;
  calendarId: string | null;
  calendarName: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
}

/** Item de `GET /api/org/google/calendars` */
export interface GoogleCalendar {
  id: string;
  summary: string;
  primary: boolean;
}
