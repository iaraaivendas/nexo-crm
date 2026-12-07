/** Cliente mínimo do Google (OAuth e Calendar API v3) sobre fetch. */

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
] as const;

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const CALENDAR_API = "https://www.googleapis.com/calendar/v3";

export class GoogleError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`Google respondeu ${status}`);
  }

  /** Código do erro: do OAuth (`invalid_grant`) ou da API (`notFound`). */
  get reason(): string | null {
    const b = this.body as {
      error?: string | { errors?: { reason?: string }[]; status?: string };
    } | null;
    if (typeof b?.error === "string") return b.error;
    return b?.error?.errors?.[0]?.reason ?? b?.error?.status ?? null;
  }
}

export interface GoogleClientOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface GoogleTokens {
  accessToken: string;
  /** O Google só devolve no primeiro consentimento (ou com `prompt=consent`). */
  refreshToken: string | null;
  expiresAt: Date;
  scope: string;
}

export interface GoogleCalendar {
  id: string;
  summary: string;
  primary: boolean;
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
}
interface CalendarListEntry {
  id: string;
  summary?: string;
  summaryOverride?: string;
  primary?: boolean;
}

const toCalendar = (c: CalendarListEntry): GoogleCalendar => ({
  id: c.id,
  summary: c.summaryOverride ?? c.summary ?? c.id,
  primary: c.primary === true,
});

export function createGoogleClient(opts: GoogleClientOptions) {
  const doFetch = opts.fetch ?? fetch;

  async function send<T>(url: string, init: RequestInit): Promise<T> {
    const res = await doFetch(url, {
      ...init,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      // corpo não-JSON: devolve o texto como veio
    }
    if (!res.ok) throw new GoogleError(res.status, parsed);
    return parsed as T;
  }

  const form = (fields: Record<string, string>): RequestInit => ({
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });

  const tokens = (r: TokenResponse): GoogleTokens => ({
    accessToken: r.access_token,
    refreshToken: r.refresh_token ?? null,
    expiresAt: new Date(Date.now() + r.expires_in * 1000),
    scope: r.scope ?? "",
  });

  const api = <T>(accessToken: string, path: string, init: RequestInit = {}) =>
    send<T>(`${CALENDAR_API}${path}`, {
      ...init,
      headers: { ...init.headers, authorization: `Bearer ${accessToken}` },
    });

  const enc = encodeURIComponent;

  return {
    /** URL do consentimento: offline (refresh token) e sempre pedindo consentimento. */
    authUrl(state: string): string {
      const params = new URLSearchParams({
        client_id: opts.clientId,
        redirect_uri: opts.redirectUri,
        response_type: "code",
        scope: GOOGLE_SCOPES.join(" "),
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: "true",
        state,
      });
      return `${AUTH_URL}?${params}`;
    },

    async exchangeCode(code: string): Promise<GoogleTokens> {
      return tokens(
        await send<TokenResponse>(
          TOKEN_URL,
          form({
            code,
            client_id: opts.clientId,
            client_secret: opts.clientSecret,
            redirect_uri: opts.redirectUri,
            grant_type: "authorization_code",
          }),
        ),
      );
    },

    async refresh(refreshToken: string): Promise<GoogleTokens> {
      return tokens(
        await send<TokenResponse>(
          TOKEN_URL,
          form({
            refresh_token: refreshToken,
            client_id: opts.clientId,
            client_secret: opts.clientSecret,
            grant_type: "refresh_token",
          }),
        ),
      );
    },

    /** Revogar o refresh token revoga também os access tokens dele. */
    async revoke(token: string): Promise<void> {
      await send(REVOKE_URL, form({ token }));
    },

    /** Calendários em que a pessoa pode criar eventos. */
    async listCalendars(accessToken: string): Promise<GoogleCalendar[]> {
      const out: GoogleCalendar[] = [];
      let pageToken: string | undefined;
      do {
        const params = new URLSearchParams({ minAccessRole: "writer", maxResults: "250" });
        if (pageToken) params.set("pageToken", pageToken);
        const page = await api<{ items?: CalendarListEntry[]; nextPageToken?: string }>(
          accessToken,
          `/users/me/calendarList?${params}`,
        );
        out.push(...(page.items ?? []).map(toCalendar));
        pageToken = page.nextPageToken;
      } while (pageToken);
      return out;
    },

    /** Um calendário da lista; `primary` é o principal (o id dele é o e-mail da conta). */
    async getCalendar(accessToken: string, calendarId: string): Promise<GoogleCalendar> {
      return toCalendar(
        await api<CalendarListEntry>(accessToken, `/users/me/calendarList/${enc(calendarId)}`),
      );
    },
  };
}

export type GoogleClient = ReturnType<typeof createGoogleClient>;
