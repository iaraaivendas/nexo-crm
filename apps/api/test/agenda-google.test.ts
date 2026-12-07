import * as schema from "@nexo/db";
import { createCipher } from "@nexo/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  createTestApp,
  memberSession,
  seedOrganization,
  type TestContext,
  testConfig,
} from "./helpers.ts";

let ctx: TestContext;
let orgId: string;
let admin: { cookie: string; userId: string };
let locationId: string;
let contactId: string;

const HOURS = { "1": [{ start: "09:00", end: "18:00" }], "2": [{ start: "09:00", end: "18:00" }] };

beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp({ withQueues: true });
  await ctx.queues?.googleSync.obliterate({ force: true });
  orgId = (await seedOrganization(ctx.db, { plan: "profissional" })).id;
  admin = await memberSession(ctx, orgId, "dra@exemplo.com", "admin");
  const loc = await req("POST", "/api/org/locations", { name: "Centro", openingHours: HOURS });
  locationId = loc.json().id;
  const [c] = await schema.withOrg(ctx.db, orgId, (tx) =>
    tx
      .insert(schema.contacts)
      .values({ organizationId: orgId, name: "Maria", phone: "+5551900000001" })
      .returning(),
  );
  contactId = c?.id ?? "";
});
afterAll(() => ctx.close());

const req = (method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: { cookie: admin.cookie },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });

async function linkGoogle() {
  const cipher = createCipher(testConfig.encryptionKey);
  const [link] = await schema.withOrg(ctx.db, orgId, (tx) =>
    tx
      .insert(schema.googleCalendarLinks)
      .values({
        organizationId: orgId,
        userId: admin.userId,
        email: "dra@gmail.com",
        accessTokenEncrypted: cipher.encrypt("a"),
        refreshTokenEncrypted: cipher.encrypt("r"),
        tokenExpiresAt: new Date(Date.now() + 3_600_000),
      })
      .returning(),
  );
  if (!link) throw new Error("sem vínculo");
  return link;
}

const create = () =>
  req("POST", "/api/org/appointments", {
    contactId,
    professionalId: admin.userId,
    locationId,
    startsAt: "2031-03-03T13:00:00.000Z",
    durationMin: 60,
    subject: "Avaliação",
    status: "confirmado",
  });

describe("agenda com Google", () => {
  it("profissional sem Google: sync null e nada na fila", async () => {
    const res = await create();
    expect(res.json().sync).toBeNull();
    expect(await ctx.queues?.googleSync.getJobCounts("waiting", "delayed")).toEqual({
      waiting: 0,
      delayed: 0,
    });
  });

  it("profissional com Google: sai pendente e enfileira a sincronização em criar e alterar", async () => {
    await linkGoogle();
    const res = await create();
    expect(res.json().sync).toEqual({ status: "pendente", error: null });
    const patched = await req("PATCH", `/api/org/appointments/${res.json().id}`, {
      status: "cancelado",
    });
    expect(patched.json().sync).toEqual({ status: "pendente", error: null });
    const jobs = (await ctx.queues?.googleSync.getJobs(["waiting"])) ?? [];
    expect(jobs.map((j) => j.data)).toEqual([
      { organizationId: orgId, appointmentId: res.json().id },
      { organizationId: orgId, appointmentId: res.json().id },
    ]);
  });

  it("blocos do Google entram na lista do período, filtrados por profissional", async () => {
    const link = await linkGoogle();
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.insert(schema.googleEventsCache).values([
        {
          organizationId: orgId,
          linkId: link.id,
          userId: admin.userId,
          googleEventId: "g1",
          startsAt: new Date("2031-03-03T18:00:00Z"),
          endsAt: new Date("2031-03-03T19:00:00Z"),
          title: "Dentista",
        },
        {
          organizationId: orgId,
          linkId: link.id,
          userId: admin.userId,
          googleEventId: "g2",
          startsAt: new Date("2031-03-10T18:00:00Z"),
          endsAt: new Date("2031-03-10T19:00:00Z"),
          title: "Fora do período",
        },
      ]),
    );
    const list = await req(
      "GET",
      "/api/org/appointments?from=2031-03-03T00:00:00.000Z&to=2031-03-04T00:00:00.000Z",
    );
    expect(list.json().googleBlocks).toEqual([
      {
        id: expect.any(String),
        professionalId: admin.userId,
        start: "2031-03-03T18:00:00.000Z",
        end: "2031-03-03T19:00:00.000Z",
        title: "Dentista",
      },
    ]);
    const other = await req("GET", "/api/org/appointments?professionalId=outra-pessoa");
    expect(other.json().googleBlocks).toEqual([]);
  });
});
