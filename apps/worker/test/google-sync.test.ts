import { randomUUID } from "node:crypto";
import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import { createCipher, DEV_ENCRYPTION_KEY } from "@nexo/db";
import { truncateAll } from "@nexo/db/test";
import { createGoogleClient } from "@nexo/google";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { pollGoogleEvents } from "../src/google/poll-events.ts";
import { syncAppointment } from "../src/google/sync-appointment.ts";
import { fakePublisher, testDb } from "./helpers.ts";

const db: Db = testDb();
afterAll(() => db.$client.end());
const cipher = createCipher(DEV_ENCRYPTION_KEY);

interface Call {
  method: string;
  url: string;
  body: Record<string, unknown> | null;
}
let calls: Call[];
/** Respostas por "MÉTODO caminho" (o primeiro que casar); padrão: 200 {}. */
let routes: { match: string; status?: number; body: unknown; once?: boolean; throws?: Error }[];

const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = new URL(String(url));
  const method = init?.method ?? "GET";
  const raw = init?.body ? String(init.body) : "";
  calls.push({ method, url: u.toString(), body: raw.startsWith("{") ? JSON.parse(raw) : null });
  const key = `${method} ${u.pathname}${u.search}`;
  const i = routes.findIndex((r) => key.startsWith(r.match) || key.includes(r.match));
  const route = routes[i];
  if (route?.once) routes.splice(i, 1);
  if (route?.throws) throw route.throws;
  return new Response(route ? JSON.stringify(route.body) : "{}", {
    status: route?.status ?? 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const google = createGoogleClient({
  clientId: "c",
  clientSecret: "s",
  redirectUri: "http://localhost/cb",
  fetch: fakeFetch,
});

let orgId: string;
let proId: string;
let otherProId: string;
let contactId: string;
let locationId: string;
let linkId: string;
let pub: ReturnType<typeof fakePublisher>;

async function seedUser(name: string) {
  const id = randomUUID();
  await db.insert(schema.user).values({
    id,
    name,
    email: `${id.slice(0, 8)}@exemplo.com`,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return id;
}

beforeEach(async () => {
  await truncateAll(db);
  calls = [];
  routes = [];
  pub = fakePublisher();
  orgId = randomUUID();
  await db.insert(schema.organization).values({
    id: orgId,
    name: "Clínica",
    slug: `o-${orgId.slice(0, 8)}`,
    plan: "premium",
    createdAt: new Date(),
  });
  proId = await seedUser("Dra. Ana");
  otherProId = await seedUser("Dr. Bruno");
  await schema.withOrg(db, orgId, async (tx) => {
    const [c] = await tx
      .insert(schema.contacts)
      .values({ organizationId: orgId, name: "Maria Souza", phone: "+5551900000001" })
      .returning();
    const [l] = await tx
      .insert(schema.locations)
      .values({ organizationId: orgId, name: "Centro", address: "Rua das Flores, Centro" })
      .returning();
    const [link] = await tx
      .insert(schema.googleCalendarLinks)
      .values({
        organizationId: orgId,
        userId: proId,
        email: "dra@gmail.com",
        accessTokenEncrypted: cipher.encrypt("ya29.valido"),
        refreshTokenEncrypted: cipher.encrypt("1//r"),
        tokenExpiresAt: new Date(Date.now() + 3_600_000),
        calendarId: "dra@gmail.com",
      })
      .returning();
    contactId = c?.id ?? "";
    locationId = l?.id ?? "";
    linkId = link?.id ?? "";
  });
});

async function seedAppointment(values: Partial<typeof schema.appointments.$inferInsert> = {}) {
  const [a] = await schema.withOrg(db, orgId, (tx) =>
    tx
      .insert(schema.appointments)
      .values({
        organizationId: orgId,
        contactId,
        professionalId: proId,
        locationId,
        startsAt: new Date("2031-03-03T13:00:00.000Z"),
        durationMin: 60,
        subject: "Avaliação",
        status: "confirmado",
        syncStatus: "pendente",
        ...values,
      })
      .returning(),
  );
  if (!a) throw new Error("sem agendamento");
  return a;
}

const reload = async (id: string) => {
  const [a] = await schema.withOrg(db, orgId, (tx) =>
    tx.select().from(schema.appointments).where(eq(schema.appointments.id, id)),
  );
  return a;
};
const deps = () => ({ db, google, cipher, publish: pub.publish });
const job = (appointmentId: string) => ({ organizationId: orgId, appointmentId });

describe("sincronização CRM → Google", () => {
  it("cria o evento no calendário do profissional, no fuso da organização, e marca ok", async () => {
    routes.push({ match: "POST /calendar/v3/calendars/", body: { id: "evt-1" } });
    const a = await seedAppointment({ notes: "Primeira vez" });
    await syncAppointment(deps(), job(a.id));

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      "https://www.googleapis.com/calendar/v3/calendars/dra%40gmail.com/events",
    );
    expect(calls[0]?.body).toMatchObject({
      summary: "Avaliação · Maria Souza",
      location: "Rua das Flores, Centro",
      start: { dateTime: "2031-03-03T10:00:00-03:00", timeZone: "America/Sao_Paulo" },
      end: { dateTime: "2031-03-03T11:00:00-03:00", timeZone: "America/Sao_Paulo" },
      status: "confirmed",
      extendedProperties: { private: { nexoAppointmentId: a.id } },
    });
    expect(String(calls[0]?.body?.description)).toContain("Observações: Primeira vez");
    expect(await reload(a.id)).toMatchObject({
      googleEventId: "evt-1",
      googleCalendarId: "dra@gmail.com",
      googleUserId: proId,
      syncStatus: "ok",
      syncError: null,
    });
    expect(pub.published).toContainEqual({
      orgId,
      event: { type: "appointment.updated", appointmentId: a.id },
    });
  });

  it("erro do Google marca erro com motivo e relança para a fila tentar de novo", async () => {
    routes.push({
      match: "POST /calendar/v3/calendars/",
      status: 500,
      body: { error: { code: 500 } },
    });
    const a = await seedAppointment();
    await expect(syncAppointment(deps(), job(a.id))).rejects.toThrow("Google respondeu 500");
    expect(await reload(a.id)).toMatchObject({
      syncStatus: "erro",
      syncError: "Google indisponível (500); tentando de novo",
      googleEventId: null,
    });
  });

  it("cria com id fixo, derivado do agendamento: a nova tentativa não duplica o evento", async () => {
    routes.push({ match: "POST /calendar/v3/calendars/", body: { id: "x" } });
    const a = await seedAppointment();
    await syncAppointment(deps(), job(a.id));
    const id = a.id.replace(/-/g, "");
    expect(calls[0]?.body?.id).toBe(id);
    // Google aceita só 0-9 e a-v (base32hex), de 5 a 1024 caracteres.
    expect(id).toMatch(/^[0-9a-v]{5,1024}$/);
  });

  it("tempo esgotado ao criar: marca erro com motivo e relança; a nova tentativa (409) altera o mesmo evento", async () => {
    const timeout = new DOMException("The operation was aborted due to timeout", "TimeoutError");
    routes.push({ match: "POST /calendar/v3/calendars/", body: {}, throws: timeout, once: true });
    const a = await seedAppointment();
    await expect(syncAppointment(deps(), job(a.id))).rejects.toThrow();
    expect(await reload(a.id)).toMatchObject({
      syncStatus: "erro",
      syncError: "O Google não respondeu a tempo; tentando de novo",
      googleEventId: null,
    });

    // O Google tinha criado o evento: o id fixo responde 409 e o CRM altera o que já existe.
    calls = [];
    const id = a.id.replace(/-/g, "");
    routes.push({
      match: "POST /calendar/v3/calendars/",
      status: 409,
      body: { error: { code: 409, errors: [{ reason: "duplicate" }] } },
    });
    routes.push({ match: "PATCH /calendar/v3/calendars/", body: { id } });
    await syncAppointment(deps(), job(a.id));
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      "POST /calendar/v3/calendars/dra%40gmail.com/events",
      `PATCH /calendar/v3/calendars/dra%40gmail.com/events/${id}`,
    ]);
    expect(await reload(a.id)).toMatchObject({
      googleEventId: id,
      syncStatus: "ok",
      syncError: null,
    });
  });

  it("altera o mesmo evento e, ao cancelar, apaga do Google", async () => {
    const a = await seedAppointment({
      googleEventId: "evt-1",
      googleCalendarId: "dra@gmail.com",
      googleUserId: proId,
      status: "pre_reservado",
    });
    await syncAppointment(deps(), job(a.id));
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      "PATCH /calendar/v3/calendars/dra%40gmail.com/events/evt-1",
    ]);
    expect(calls[0]?.body).toMatchObject({ status: "tentative" });

    calls = [];
    await schema.withOrg(db, orgId, (tx) =>
      tx
        .update(schema.appointments)
        .set({ status: "cancelado" })
        .where(eq(schema.appointments.id, a.id)),
    );
    await syncAppointment(deps(), job(a.id));
    expect(calls.map((c) => c.method)).toEqual(["DELETE"]);
    expect(await reload(a.id)).toMatchObject({ googleEventId: null, syncStatus: "ok" });
  });

  it("evento apagado à mão no Google é criado de novo na próxima alteração", async () => {
    routes.push({ match: "PATCH /calendar/v3/", status: 404, body: { error: { code: 404 } } });
    routes.push({ match: "POST /calendar/v3/", body: { id: "evt-2" } });
    const a = await seedAppointment({
      googleEventId: "evt-1",
      googleCalendarId: "dra@gmail.com",
      googleUserId: proId,
    });
    await syncAppointment(deps(), job(a.id));
    expect((await reload(a.id))?.googleEventId).toBe("evt-2");
  });

  it("trocar para profissional sem Google apaga do calendário do anterior e zera o sync", async () => {
    const a = await seedAppointment({
      googleEventId: "evt-1",
      googleCalendarId: "dra@gmail.com",
      googleUserId: proId,
      professionalId: otherProId,
    });
    await syncAppointment(deps(), job(a.id));
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      "DELETE /calendar/v3/calendars/dra%40gmail.com/events/evt-1",
    ]);
    expect(await reload(a.id)).toMatchObject({
      googleEventId: null,
      googleUserId: null,
      syncStatus: null,
    });
  });
});

describe("leitura dos eventos do Google", () => {
  const cacheRows = () =>
    schema.withOrg(db, orgId, (tx) => tx.select().from(schema.googleEventsCache));
  const now = new Date("2031-03-01T12:00:00.000Z");

  it("grava os eventos de fora do CRM e guarda o syncToken", async () => {
    const a = await seedAppointment({ googleEventId: "evt-crm", googleUserId: proId });
    routes.push({
      match: "GET /calendar/v3/calendars/dra%40gmail.com/events",
      body: {
        items: [
          {
            id: "evt-crm",
            summary: "Avaliação · Maria",
            start: { dateTime: "2031-03-03T10:00:00-03:00" },
            end: { dateTime: "2031-03-03T11:00:00-03:00" },
          },
          {
            id: "evt-pessoal",
            summary: "Dentista",
            start: { dateTime: "2031-03-03T15:00:00-03:00" },
            end: { dateTime: "2031-03-03T16:00:00-03:00" },
          },
        ],
        nextSyncToken: "sync-1",
      },
    });
    await pollGoogleEvents({ db, google, cipher, now: () => now });

    const listed = new URL(calls[0]?.url ?? "");
    expect(listed.searchParams.get("syncToken")).toBeNull();
    expect(listed.searchParams.get("timeMin")).toBe("2031-02-22T12:00:00.000Z");
    expect(listed.searchParams.get("singleEvents")).toBe("true");
    const rows = await cacheRows();
    expect(rows).toEqual([
      expect.objectContaining({
        userId: proId,
        googleEventId: "evt-pessoal",
        title: "Dentista",
        startsAt: new Date("2031-03-03T18:00:00.000Z"),
        endsAt: new Date("2031-03-03T19:00:00.000Z"),
      }),
    ]);
    expect(a.id).toBeTruthy();
    const [link] = await schema.withOrg(db, orgId, (tx) =>
      tx.select().from(schema.googleCalendarLinks),
    );
    expect(link).toMatchObject({ syncToken: "sync-1", lastSyncAt: now, lastError: null });
  });

  it("incremental: apaga cancelados, esconde privados e trata dia inteiro; 410 recomeça sem token", async () => {
    await schema.withOrg(db, orgId, async (tx) => {
      await tx
        .update(schema.googleCalendarLinks)
        .set({ syncToken: "velho" })
        .where(eq(schema.googleCalendarLinks.id, linkId));
      await tx.insert(schema.googleEventsCache).values({
        organizationId: orgId,
        linkId,
        userId: proId,
        googleEventId: "evt-apagado",
        startsAt: new Date("2031-03-02T12:00:00Z"),
        endsAt: new Date("2031-03-02T13:00:00Z"),
      });
    });
    routes.push({
      match:
        "GET /calendar/v3/calendars/dra%40gmail.com/events?singleEvents=true&maxResults=250&syncToken=velho",
      status: 410,
      body: { error: { code: 410 } },
      once: true,
    });
    routes.push({
      match: "GET /calendar/v3/calendars/dra%40gmail.com/events",
      body: {
        items: [
          { id: "evt-apagado", status: "cancelled" },
          {
            id: "evt-privado",
            visibility: "private",
            summary: "Consulta médica",
            start: { dateTime: "2031-03-04T09:00:00-03:00" },
            end: { dateTime: "2031-03-04T10:00:00-03:00" },
          },
          {
            id: "evt-feriado",
            summary: "Viagem",
            start: { date: "2031-03-05" },
            end: { date: "2031-03-06" },
          },
          {
            id: "evt-livre",
            summary: "Lembrete",
            transparency: "transparent",
            start: { dateTime: "2031-03-04T12:00:00-03:00" },
            end: { dateTime: "2031-03-04T12:30:00-03:00" },
          },
        ],
        nextSyncToken: "sync-2",
      },
    });
    await pollGoogleEvents({ db, google, cipher, now: () => now });

    expect(new URL(calls[0]?.url ?? "").searchParams.get("syncToken")).toBe("velho");
    expect(new URL(calls[1]?.url ?? "").searchParams.get("syncToken")).toBeNull();
    const rows = (await cacheRows()).sort((x, y) => x.googleEventId.localeCompare(y.googleEventId));
    expect(rows.map((r) => [r.googleEventId, r.title, r.startsAt.toISOString()])).toEqual([
      ["evt-feriado", "Viagem", "2031-03-05T03:00:00.000Z"],
      ["evt-privado", "Ocupado", "2031-03-04T12:00:00.000Z"],
    ]);
  });
});
