import * as schema from "@nexo/db";
import type { RealtimeEvent } from "@nexo/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { RealtimeHub } from "../src/realtime/hub.ts";
import { createTestApp, memberSession, seedOrganization, type TestContext } from "./helpers.ts";

let ctx: TestContext;
let orgId: string;
let admin: { cookie: string; userId: string };
let events: RealtimeEvent[];

beforeEach(async () => {
  if (ctx) await ctx.close();
  events = [];
  const realtime = {
    publish: async (_org: string, event: RealtimeEvent) => {
      events.push(event);
    },
  } as unknown as RealtimeHub;
  ctx = await createTestApp({ realtime });
  orgId = (await seedOrganization(ctx.db, { plan: "profissional" })).id;
  admin = await memberSession(ctx, orgId, "admin@exemplo.com", "admin");
});
afterAll(() => ctx.close());

const req = (
  method: "GET" | "POST" | "PATCH" | "DELETE",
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

// Fuso da organização: America/Sao_Paulo (UTC-3). 03/03/2031 é segunda-feira; 09/03/2031, domingo.
const MON_10H = "2031-03-03T13:00:00.000Z";
const MON_17H30 = "2031-03-03T20:30:00.000Z";
const MON_18H30 = "2031-03-03T21:30:00.000Z";
const SUN_10H = "2031-03-09T13:00:00.000Z";
const WEEKDAYS = { start: "09:00", end: "18:00" };
const HOURS = {
  "1": [WEEKDAYS],
  "2": [WEEKDAYS],
  "3": [WEEKDAYS],
  "4": [WEEKDAYS],
  "5": [WEEKDAYS],
};

async function createLocation(name = "Unidade Centro", cookie = admin.cookie) {
  const res = await req(
    "POST",
    "/api/org/locations",
    { name, address: "Rua das Flores, Centro", openingHours: HOURS },
    cookie,
  );
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string; name: string };
}

async function seedContact(name = "Paciente", phone = "+5551900000001", org = orgId) {
  const [c] = await schema.withOrg(ctx.db, org, (tx) =>
    tx.insert(schema.contacts).values({ organizationId: org, name, phone }).returning(),
  );
  if (!c) throw new Error("sem contato");
  return c;
}

type Appointment = {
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
  status: string;
  sync: unknown;
};

const input = (contactId: string, locationId: string, extra: Record<string, unknown> = {}) => ({
  contactId,
  professionalId: admin.userId,
  locationId,
  startsAt: MON_10H,
  durationMin: 60,
  subject: "Avaliação",
  status: "confirmado",
  ...extra,
});

describe("unidades", () => {
  it("admin cria, lista e edita; horário inválido dá 422; usuário comum não cria", async () => {
    const loc = await createLocation();
    expect(loc).toMatchObject({
      name: "Unidade Centro",
      address: "Rua das Flores, Centro",
      openingHours: HOURS,
    });
    const patched = await req("PATCH", `/api/org/locations/${loc.id}`, { name: "Centro" });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({ name: "Centro", openingHours: HOURS });
    const list = await req("GET", "/api/org/locations");
    expect(list.json()).toEqual([expect.objectContaining({ id: loc.id, name: "Centro" })]);

    const bad = await req("POST", "/api/org/locations", {
      name: "Sul",
      address: null,
      openingHours: { "1": [{ start: "18:00", end: "09:00" }] },
    });
    expect(bad.statusCode).toBe(422);
    const user = await memberSession(ctx, orgId, "usuario@exemplo.com", "usuario");
    const denied = await req(
      "POST",
      "/api/org/locations",
      { name: "Norte", address: null, openingHours: {} },
      user.cookie,
    );
    expect(denied.statusCode).toBe(403);
    expect((await req("GET", "/api/org/locations", undefined, user.cookie)).statusCode).toBe(200);
  });

  it("não remove unidade com agendamento futuro; sem ele, some da lista", async () => {
    const loc = await createLocation();
    const contact = await seedContact();
    const created = await req("POST", "/api/org/appointments", input(contact.id, loc.id));
    expect(created.statusCode).toBe(201);
    const blocked = await req("DELETE", `/api/org/locations/${loc.id}`);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toEqual({ error: "location_in_use" });

    const cancel = await req("PATCH", `/api/org/appointments/${created.json().id}`, {
      status: "cancelado",
    });
    expect(cancel.statusCode).toBe(200);
    expect((await req("DELETE", `/api/org/locations/${loc.id}`)).statusCode).toBe(204);
    expect((await req("GET", "/api/org/locations")).json()).toEqual([]);
    const reuse = await req("POST", "/api/org/appointments", input(contact.id, loc.id));
    expect(reuse.statusCode).toBe(422);
  });
});

describe("agendamentos", () => {
  it("fora do horário sem confirmação dá 409 com o horário do dia e nada é gravado", async () => {
    const loc = await createLocation();
    const contact = await seedContact();
    for (const startsAt of [MON_18H30, MON_17H30]) {
      const res = await req(
        "POST",
        "/api/org/appointments",
        input(contact.id, loc.id, { startsAt }),
      );
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: "fora_do_horario", openingHours: [WEEKDAYS] });
    }
    const sunday = await req(
      "POST",
      "/api/org/appointments",
      input(contact.id, loc.id, { startsAt: SUN_10H }),
    );
    expect(sunday.json()).toEqual({ error: "fora_do_horario", openingHours: [] });
    const list = await req("GET", "/api/org/appointments");
    expect(list.json()).toEqual({ items: [], googleBlocks: [] });

    const confirmed = await req(
      "POST",
      "/api/org/appointments",
      input(contact.id, loc.id, { startsAt: MON_18H30, confirmOutsideHours: true }),
    );
    expect(confirmed.statusCode).toBe(201);
  });

  it("cria com contato, card, profissional e unidade; vai para a linha do tempo, a ficha e o card", async () => {
    const loc = await createLocation();
    const contact = await seedContact("Maria Souza");
    const pipeline = (await req("POST", "/api/org/pipelines", { name: "Vendas" })).json();
    const deal = await req("POST", "/api/org/deals", {
      pipelineId: pipeline.id,
      contactId: contact.id,
    });
    expect(deal.statusCode).toBe(201);

    const res = await req(
      "POST",
      "/api/org/appointments",
      input(contact.id, loc.id, { notes: "Primeira vez", status: "pre_reservado" }),
    );
    expect(res.statusCode).toBe(201);
    const a = res.json() as Appointment;
    expect(a).toEqual({
      id: expect.any(String),
      contact: { id: contact.id, name: "Maria Souza", phone: "+5551900000001" },
      dealId: deal.json().id,
      professional: { id: admin.userId, name: "Pessoa Teste" },
      location: { id: loc.id, name: "Unidade Centro" },
      startsAt: MON_10H,
      endsAt: "2031-03-03T14:00:00.000Z",
      durationMin: 60,
      subject: "Avaliação",
      notes: "Primeira vez",
      status: "pre_reservado",
      sync: null,
    });
    expect(events).toContainEqual({ type: "appointment.updated", appointmentId: a.id });

    const card = await req("GET", `/api/org/deals/${deal.json().id}`);
    expect(card.json().nextAppointment).toEqual({
      id: a.id,
      startsAt: MON_10H,
      status: "pre_reservado",
    });
    const ficha = await req("GET", `/api/org/contacts/${contact.id}`);
    expect(ficha.json().appointments).toEqual([a]);
    const timeline = await req("GET", `/api/org/contacts/${contact.id}/timeline?type=agendamento`);
    expect(timeline.json()).toEqual([
      expect.objectContaining({
        type: "agendamento",
        author: { type: "user", id: admin.userId, name: "Pessoa Teste" },
        data: {
          appointmentId: a.id,
          action: "criado",
          startsAt: MON_10H,
          status: "pre_reservado",
          subject: "Avaliação",
          locationName: "Unidade Centro",
        },
      }),
    ]);
  });

  it("editar e cancelar ficam na linha do tempo; cancelado sai do próximo agendamento", async () => {
    const loc = await createLocation();
    const contact = await seedContact();
    const pipeline = (await req("POST", "/api/org/pipelines", { name: "Vendas" })).json();
    const deal = (
      await req("POST", "/api/org/deals", { pipelineId: pipeline.id, contactId: contact.id })
    ).json();
    const a = (await req("POST", "/api/org/appointments", input(contact.id, loc.id))).json();

    const late = await req("PATCH", `/api/org/appointments/${a.id}`, { startsAt: MON_18H30 });
    expect(late.statusCode).toBe(409);
    const moved = await req("PATCH", `/api/org/appointments/${a.id}`, {
      startsAt: "2031-03-04T15:00:00.000Z",
      durationMin: 30,
    });
    expect(moved.statusCode).toBe(200);
    expect(moved.json()).toMatchObject({
      startsAt: "2031-03-04T15:00:00.000Z",
      endsAt: "2031-03-04T15:30:00.000Z",
      status: "confirmado",
    });
    // Só o estado mudou: não confere o horário de novo, mesmo com o formulário inteiro.
    const done = await req("PATCH", `/api/org/appointments/${a.id}`, {
      ...input(contact.id, loc.id),
      startsAt: "2031-03-04T15:00:00.000Z",
      durationMin: 30,
      status: "cancelado",
    });
    expect(done.statusCode).toBe(200);

    const card = await req("GET", `/api/org/deals/${deal.id}`);
    expect(card.json().nextAppointment).toBeNull();
    const timeline = await req("GET", `/api/org/contacts/${contact.id}/timeline?type=agendamento`);
    expect(timeline.json().map((e: { data: { action: string } }) => e.data.action)).toEqual([
      "cancelado",
      "alterado",
      "criado",
    ]);
  });

  it("lista por período, profissional, unidade e estado", async () => {
    const centro = await createLocation("Centro");
    const sul = await createLocation("Sul");
    const contact = await seedContact();
    const other = await memberSession(ctx, orgId, "dra@exemplo.com", "usuario");
    const make = async (extra: Record<string, unknown>) => {
      const res = await req("POST", "/api/org/appointments", input(contact.id, centro.id, extra));
      expect(res.statusCode).toBe(201);
      return res.json() as Appointment;
    };
    const a = await make({});
    const b = await make({ startsAt: "2031-03-04T13:00:00.000Z", locationId: sul.id });
    const c = await make({ startsAt: "2031-03-05T13:00:00.000Z", professionalId: other.userId });
    const d = await make({ startsAt: "2031-03-06T13:00:00.000Z", status: "cancelado" });

    const ids = async (query: string) =>
      ((await req("GET", `/api/org/appointments${query}`)).json().items as Appointment[]).map(
        (x) => x.id,
      );
    expect(await ids("")).toEqual([a.id, b.id, c.id, d.id]);
    // Começou antes de `from` e ainda está acontecendo: entra.
    expect(await ids("?from=2031-03-03T13:30:00.000Z&to=2031-03-05T00:00:00.000Z")).toEqual([
      a.id,
      b.id,
    ]);
    expect(await ids(`?professionalId=${other.userId}`)).toEqual([c.id]);
    expect(await ids(`?locationId=${sul.id}`)).toEqual([b.id]);
    expect(await ids("?status=confirmado,pre_reservado")).toEqual([a.id, b.id, c.id]);
  });

  it("recusa contato, profissional, unidade e card que não servem", async () => {
    const loc = await createLocation();
    const contact = await seedContact();
    const otherOrg = (await seedOrganization(ctx.db)).id;
    const stranger = await seedContact("De fora", "+5551900000009", otherOrg);
    const outsider = await memberSession(ctx, otherOrg, "fora@exemplo.com", "admin");
    const cases: [Record<string, unknown>, string][] = [
      [{ contactId: stranger.id }, "contactId"],
      [{ contactId: "nao-existe" }, "contactId"],
      [{ professionalId: outsider.userId }, "professionalId"],
      [{ locationId: "00000000-0000-4000-8000-000000000000" }, "locationId"],
      [{ dealId: "00000000-0000-4000-8000-000000000000" }, "dealId"],
      [{ subject: " " }, "subject"],
    ];
    for (const [extra, path] of cases) {
      const res = await req("POST", "/api/org/appointments", input(contact.id, loc.id, extra));
      expect(res.statusCode, path).toBe(422);
      expect(res.json().issues[0].path, path).toEqual([path]);
    }
  });

  it("outra organização não vê nem altera", async () => {
    const loc = await createLocation();
    const contact = await seedContact();
    const a = (await req("POST", "/api/org/appointments", input(contact.id, loc.id))).json();
    const otherOrg = (await seedOrganization(ctx.db)).id;
    const outsider = await memberSession(ctx, otherOrg, "fora@exemplo.com", "admin");

    const patch = await req(
      "PATCH",
      `/api/org/appointments/${a.id}`,
      { status: "cancelado" },
      outsider.cookie,
    );
    expect(patch.statusCode).toBe(404);
    const list = await req("GET", "/api/org/appointments", undefined, outsider.cookie);
    expect(list.json()).toEqual({ items: [], googleBlocks: [] });
    const locPatch = await req(
      "PATCH",
      `/api/org/locations/${loc.id}`,
      { name: "Minha" },
      outsider.cookie,
    );
    expect(locPatch.statusCode).toBe(404);
    expect((await req("GET", "/api/org/locations", undefined, outsider.cookie)).json()).toEqual([]);
  });
});
