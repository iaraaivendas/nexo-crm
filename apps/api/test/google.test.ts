import * as schema from "@nexo/db";
import { createCipher } from "@nexo/db";
import { createGoogleClient, GOOGLE_SCOPES } from "@nexo/google";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { signState } from "../src/google/oauth.ts";
import {
  createTestApp,
  memberSession,
  seedOrganization,
  type TestContext,
  testConfig,
} from "./helpers.ts";

const PRIMARY = { id: "dra@gmail.com", summary: "dra@gmail.com", primary: true };
const CLINIC = { id: "clinica@group.calendar.google.com", summary: "Clínica" };
const REDIRECT = "http://localhost:5173/api/org/google/callback";

let ctx: TestContext;
let orgId: string;
let admin: { cookie: string; userId: string };
let calls: { url: string; body: string; auth: string | null }[];
let refuseExchange: boolean;

/** Google de mentira: responde por URL e guarda as chamadas. */
const fakeGoogleFetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  const body = init?.body ? String(init.body) : "";
  calls.push({ url: u, body, auth: new Headers(init?.headers).get("authorization") });
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  if (u === "https://oauth2.googleapis.com/token") {
    const grant = new URLSearchParams(body).get("grant_type");
    if (grant === "authorization_code") {
      if (refuseExchange) return json({ error: "invalid_grant" }, 400);
      return json({
        access_token: "ya29.acesso-secreto",
        expires_in: 3599,
        refresh_token: "1//refresh-secreto",
        scope: GOOGLE_SCOPES.join(" "),
        token_type: "Bearer",
      });
    }
    return json({ access_token: "ya29.renovado", expires_in: 3599, token_type: "Bearer" });
  }
  if (u === "https://oauth2.googleapis.com/revoke") return json({});
  if (u.endsWith("/users/me/calendarList/primary")) return json(PRIMARY);
  if (u.endsWith(`/users/me/calendarList/${encodeURIComponent(CLINIC.id)}`)) return json(CLINIC);
  if (u.includes("/users/me/calendarList?")) return json({ items: [PRIMARY, CLINIC] });
  return json({ error: { code: 404, errors: [{ reason: "notFound" }] } }, 404);
}) as typeof fetch;

beforeEach(async () => {
  if (ctx) await ctx.close();
  calls = [];
  refuseExchange = false;
  const google = createGoogleClient({
    clientId: "cliente-teste",
    clientSecret: "segredo-teste",
    redirectUri: REDIRECT,
    fetch: fakeGoogleFetch,
  });
  ctx = await createTestApp({ google, withQueues: true });
  await ctx.queues?.googleSync.obliterate({ force: true });
  await ctx.queues?.googlePoll.obliterate({ force: true });
  orgId = (await seedOrganization(ctx.db)).id;
  admin = await memberSession(ctx, orgId, "dra@exemplo.com", "usuario");
});
afterAll(() => ctx.close());

const req = (
  method: "GET" | "PATCH" | "DELETE",
  url: string,
  payload?: unknown,
  cookie = admin.cookie,
) =>
  ctx.app.inject({
    method,
    url,
    headers: { cookie },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });

async function connect() {
  const res = await req("GET", "/api/org/google/connect");
  expect(res.statusCode).toBe(200);
  const state = new URL(res.json().url).searchParams.get("state") ?? "";
  const back = await req("GET", `/api/org/google/callback?code=codigo-do-google&state=${state}`);
  expect(back.statusCode).toBe(302);
  return back;
}

const linkRow = async () => {
  const [link] = await schema.withOrg(ctx.db, orgId, (tx) =>
    tx.select().from(schema.googleCalendarLinks),
  );
  return link;
};

describe("conta Google", () => {
  it("conectar devolve a URL do Google com acesso offline, consentimento, escopos e state", async () => {
    const res = await req("GET", "/api/org/google/connect");
    const url = new URL(res.json().url);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT);
    expect(url.searchParams.get("scope")?.split(" ")).toEqual([...GOOGLE_SCOPES]);
    expect(url.searchParams.get("state")).toMatch(/^[\w-]+\.[\w-]+$/);
  });

  it("callback com state inválido, vencido ou de outra pessoa volta com google=erro e não fala com o Google", async () => {
    const other = await memberSession(ctx, orgId, "outra@exemplo.com", "usuario");
    const secret = testConfig.authSecret;
    const states = [
      "abc.def",
      signState("outro-segredo", { userId: admin.userId, orgId }),
      signState(secret, { userId: admin.userId, orgId }, Date.now() - 11 * 60_000),
      signState(secret, { userId: other.userId, orgId }),
    ];
    for (const state of states) {
      const res = await req("GET", `/api/org/google/callback?code=x&state=${state}`);
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe(
        "http://localhost:5173/configuracoes/minha-conta?google=erro",
      );
    }
    expect(calls).toEqual([]);
    expect(await linkRow()).toBeUndefined();
  });

  it("callback válido grava os tokens cifrados e volta para Minha conta", async () => {
    const back = await connect();
    expect(back.headers.location).toBe(
      "http://localhost:5173/configuracoes/minha-conta?google=conectado",
    );
    const link = await linkRow();
    expect(link?.accessTokenEncrypted).not.toContain("acesso-secreto");
    expect(link?.refreshTokenEncrypted).not.toContain("refresh-secreto");
    const cipher = createCipher(testConfig.encryptionKey);
    expect(cipher.decrypt(link?.accessTokenEncrypted ?? "")).toBe("ya29.acesso-secreto");
    expect(cipher.decrypt(link?.refreshTokenEncrypted ?? "")).toBe("1//refresh-secreto");
    expect((await req("GET", "/api/org/google")).json()).toEqual({
      connected: true,
      email: "dra@gmail.com",
      calendarId: "dra@gmail.com",
      calendarName: "dra@gmail.com",
      lastSyncAt: null,
      lastError: null,
    });
  });

  it("consentimento negado ou código recusado volta com google=erro e não grava", async () => {
    const res = await req("GET", "/api/org/google/connect");
    const state = new URL(res.json().url).searchParams.get("state") ?? "";
    const denied = await req("GET", `/api/org/google/callback?error=access_denied&state=${state}`);
    expect(denied.headers.location).toBe(
      "http://localhost:5173/configuracoes/minha-conta?google=erro",
    );
    refuseExchange = true;
    const refused = await req("GET", `/api/org/google/callback?code=velho&state=${state}`);
    expect(refused.headers.location).toBe(
      "http://localhost:5173/configuracoes/minha-conta?google=erro",
    );
    expect(await linkRow()).toBeUndefined();
  });

  it("lista calendários renovando o token vencido e troca o calendário alvo", async () => {
    await connect();
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.update(schema.googleCalendarLinks).set({ tokenExpiresAt: new Date(Date.now() - 1000) }),
    );
    const list = await req("GET", "/api/org/google/calendars");
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual([PRIMARY, { ...CLINIC, primary: false }]);
    expect(calls.at(-1)?.auth).toBe("Bearer ya29.renovado");
    const cipher = createCipher(testConfig.encryptionKey);
    const link = await linkRow();
    expect(cipher.decrypt(link?.accessTokenEncrypted ?? "")).toBe("ya29.renovado");
    // O Google não mandou refresh token novo: o antigo continua.
    expect(cipher.decrypt(link?.refreshTokenEncrypted ?? "")).toBe("1//refresh-secreto");

    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.insert(schema.googleEventsCache).values({
        organizationId: orgId,
        linkId: link?.id ?? "",
        userId: admin.userId,
        googleEventId: "evento-1",
        startsAt: new Date("2031-03-03T13:00:00Z"),
        endsAt: new Date("2031-03-03T14:00:00Z"),
        title: "Particular",
      }),
    );
    const patched = await req("PATCH", "/api/org/google", { calendarId: CLINIC.id });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({ calendarId: CLINIC.id, calendarName: "Clínica" });
    const cache = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.googleEventsCache),
    );
    expect(cache).toEqual([]);
    const missing = await req("PATCH", "/api/org/google", { calendarId: "nao-existe" });
    expect(missing.statusCode).toBe(422);
  });

  it("sem conta conectada: estado desconectado e 409 google_not_connected", async () => {
    expect((await req("GET", "/api/org/google")).json()).toMatchObject({ connected: false });
    for (const res of [
      await req("GET", "/api/org/google/calendars"),
      await req("PATCH", "/api/org/google", { calendarId: "primary" }),
    ]) {
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: "google_not_connected" });
    }
  });

  it("desconectar revoga no Google e apaga o vínculo e o cache", async () => {
    await connect();
    const link = await linkRow();
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.insert(schema.googleEventsCache).values({
        organizationId: orgId,
        linkId: link?.id ?? "",
        userId: admin.userId,
        googleEventId: "evento-1",
        startsAt: new Date("2031-03-03T13:00:00Z"),
        endsAt: new Date("2031-03-03T14:00:00Z"),
      }),
    );
    const res = await req("DELETE", "/api/org/google");
    expect(res.statusCode).toBe(204);
    const revoke = calls.find((c) => c.url === "https://oauth2.googleapis.com/revoke");
    expect(new URLSearchParams(revoke?.body).get("token")).toBe("1//refresh-secreto");
    expect(await linkRow()).toBeUndefined();
    const cache = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .select()
        .from(schema.googleEventsCache)
        .where(eq(schema.googleEventsCache.userId, admin.userId)),
    );
    expect(cache).toEqual([]);
    expect((await req("GET", "/api/org/google")).json()).toMatchObject({ connected: false });
  });

  it("conectar enfileira a leitura e leva os agendamentos futuros; desconectar zera o sync", async () => {
    const appointments = await schema.withOrg(ctx.db, orgId, async (tx) => {
      const [c] = await tx
        .insert(schema.contacts)
        .values({ organizationId: orgId, name: "Maria", phone: "+5551900000001" })
        .returning();
      const [l] = await tx
        .insert(schema.locations)
        .values({ organizationId: orgId, name: "Centro" })
        .returning();
      const base = {
        organizationId: orgId,
        contactId: c?.id ?? "",
        locationId: l?.id ?? "",
        professionalId: admin.userId,
        durationMin: 60,
        subject: "Avaliação",
      };
      return tx
        .insert(schema.appointments)
        .values([
          { ...base, startsAt: new Date("2031-03-03T13:00:00Z"), status: "confirmado" },
          { ...base, startsAt: new Date("2020-03-03T13:00:00Z"), status: "realizado" },
          { ...base, startsAt: new Date("2031-03-04T13:00:00Z"), status: "cancelado" },
        ])
        .returning();
    });
    const future = appointments[0];
    await connect();
    const link = await linkRow();
    const polls = (await ctx.queues?.googlePoll.getJobs(["waiting"])) ?? [];
    expect(polls.map((j) => j.data)).toEqual([{ linkId: link?.id }]);
    const syncs = (await ctx.queues?.googleSync.getJobs(["waiting"])) ?? [];
    expect(syncs.map((j) => j.data)).toEqual([
      { organizationId: orgId, appointmentId: future?.id },
    ]);
    const reload = async () => {
      const [a] = await schema.withOrg(ctx.db, orgId, (tx) =>
        tx
          .select()
          .from(schema.appointments)
          .where(eq(schema.appointments.id, future?.id ?? "")),
      );
      return a;
    };
    expect((await reload())?.syncStatus).toBe("pendente");

    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .update(schema.appointments)
        .set({ googleEventId: "evt-1", googleUserId: admin.userId, syncStatus: "ok" })
        .where(eq(schema.appointments.id, future?.id ?? "")),
    );
    expect((await req("DELETE", "/api/org/google")).statusCode).toBe(204);
    expect(await reload()).toMatchObject({
      googleEventId: null,
      googleUserId: null,
      syncStatus: null,
    });
  });
});
