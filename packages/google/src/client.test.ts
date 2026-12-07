import { describe, expect, it } from "vitest";
import { createGoogleClient, GOOGLE_SCOPES, GoogleError } from "./client.ts";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

function fakeFetch(responses: { status?: number; body: unknown }[]) {
  const calls: Call[] = [];
  const fn = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: init?.body ? String(init.body) : "",
    });
    const next = responses.shift() ?? { body: {} };
    return new Response(JSON.stringify(next.body), {
      status: next.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { fn: fn as typeof fetch, calls };
}

const opts = {
  clientId: "cliente.apps.googleusercontent.com",
  clientSecret: "segredo",
  redirectUri: "https://crm.exemplo.com/api/org/google/callback",
};

describe("cliente do Google", () => {
  it("URL de consentimento offline, com consentimento e os dois escopos", () => {
    const google = createGoogleClient(opts);
    const url = new URL(google.authUrl("estado-assinado"));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: opts.clientId,
      redirect_uri: opts.redirectUri,
      response_type: "code",
      access_type: "offline",
      prompt: "consent",
      state: "estado-assinado",
      scope: GOOGLE_SCOPES.join(" "),
    });
  });

  it("troca o código e renova o token por formulário", async () => {
    const f = fakeFetch([
      {
        body: {
          access_token: "ya29.a",
          expires_in: 3600,
          refresh_token: "1//r",
          scope: "s",
          token_type: "Bearer",
        },
      },
      { body: { access_token: "ya29.b", expires_in: 3600 } },
    ]);
    const google = createGoogleClient({ ...opts, fetch: f.fn });
    const before = Date.now();
    const t = await google.exchangeCode("codigo");
    expect(t).toMatchObject({ accessToken: "ya29.a", refreshToken: "1//r", scope: "s" });
    expect(t.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 3_599_000);
    expect(f.calls[0]).toMatchObject({
      url: "https://oauth2.googleapis.com/token",
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
    expect(Object.fromEntries(new URLSearchParams(f.calls[0]?.body))).toEqual({
      code: "codigo",
      client_id: opts.clientId,
      client_secret: "segredo",
      redirect_uri: opts.redirectUri,
      grant_type: "authorization_code",
    });
    const r = await google.refresh("1//r");
    expect(r).toMatchObject({ accessToken: "ya29.b", refreshToken: null });
    expect(new URLSearchParams(f.calls[1]?.body).get("grant_type")).toBe("refresh_token");
  });

  it("lista calendários graváveis em várias páginas e lê um pelo id", async () => {
    const f = fakeFetch([
      {
        body: {
          items: [{ id: "dra@gmail.com", summary: "dra@gmail.com", primary: true }],
          nextPageToken: "p2",
        },
      },
      {
        body: {
          items: [
            {
              id: "c@group.calendar.google.com",
              summary: "Clínica",
              summaryOverride: "Agenda da clínica",
            },
          ],
        },
      },
      { body: { id: "c@group.calendar.google.com", summary: "Clínica" } },
    ]);
    const google = createGoogleClient({ ...opts, fetch: f.fn });
    expect(await google.listCalendars("tok")).toEqual([
      { id: "dra@gmail.com", summary: "dra@gmail.com", primary: true },
      { id: "c@group.calendar.google.com", summary: "Agenda da clínica", primary: false },
    ]);
    expect(f.calls[0]?.headers.authorization).toBe("Bearer tok");
    expect(f.calls[0]?.url).toContain("minAccessRole=writer");
    expect(f.calls[1]?.url).toContain("pageToken=p2");
    expect(await google.getCalendar("tok", "c@group.calendar.google.com")).toEqual({
      id: "c@group.calendar.google.com",
      summary: "Clínica",
      primary: false,
    });
    expect(f.calls[2]?.url).toBe(
      "https://www.googleapis.com/calendar/v3/users/me/calendarList/c%40group.calendar.google.com",
    );
  });

  it("erro do Google vira GoogleError com o motivo", async () => {
    const f = fakeFetch([
      {
        status: 400,
        body: { error: "invalid_grant", error_description: "Token has been expired or revoked." },
      },
      { status: 404, body: { error: { code: 404, errors: [{ reason: "notFound" }] } } },
    ]);
    const google = createGoogleClient({ ...opts, fetch: f.fn });
    const refresh = await google.refresh("x").catch((e: unknown) => e);
    expect(refresh).toBeInstanceOf(GoogleError);
    expect((refresh as GoogleError).reason).toBe("invalid_grant");
    const missing = (await google.getCalendar("t", "x").catch((e: unknown) => e)) as GoogleError;
    expect(missing.status).toBe(404);
    expect(missing.reason).toBe("notFound");
  });
});
