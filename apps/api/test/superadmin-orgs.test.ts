import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  createTestApp,
  memberSession,
  seedOrganization,
  signIn,
  signUp,
  superadminSession,
  type TestContext,
  testConfig,
} from "./helpers.ts";

let ctx: TestContext;
beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const newOrg = {
  name: "Be essence",
  slug: "be-essence",
  timezone: "America/Sao_Paulo",
  plan: "premium",
  adminEmail: "dona@be.exemplo.com",
};

describe("superadmin › organizações", () => {
  it("quem não é superadmin recebe 403", async () => {
    const a = await seedOrganization(ctx.db);
    const { cookie } = await memberSession(ctx, a.id, "admin@a.exemplo.com", "admin");
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/superadmin/organizations",
      headers: { cookie },
      payload: newOrg,
    });
    expect(res.statusCode).toBe(403);
  });

  it("cria a organização, convida o admin por e-mail e o convite vira associação só dessa organização", async () => {
    const cookie = await superadminSession(ctx);
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/superadmin/organizations",
      headers: { cookie },
      payload: newOrg,
    });
    expect(res.statusCode).toBe(201);
    const org = res.json();
    expect(org).toEqual({
      id: expect.any(String),
      name: "Be essence",
      slug: "be-essence",
      plan: "premium",
      timezone: "America/Sao_Paulo",
      createdAt: expect.any(String),
      membersCount: 0,
      connectionStatus: null,
      connectionPhone: null,
      lastEventAt: null,
      errorsLast24h: 0,
    });
    const [invitation] = await ctx.db
      .select()
      .from(schema.invitation)
      .where(eq(schema.invitation.organizationId, org.id));
    expect(invitation).toMatchObject({
      email: "dona@be.exemplo.com",
      role: "admin",
      status: "pending",
    });
    const body = { organization: org, invitation: invitation as { id: string } };

    const mail = ctx.mails.find((m) => m.to === "dona@be.exemplo.com");
    expect(mail?.text).toContain(`/convite/${body.invitation.id}`);

    // Superadmin não vira membro da organização criada.
    const members = await ctx.db.select().from(schema.member);
    expect(members).toHaveLength(0);

    await ctx.app.inject({ method: "GET", url: "/api/health" });
    expect((await signUp(ctx.app, "dona@be.exemplo.com", "Dona")).statusCode).toBe(200);
    const donaCookie = await signIn(ctx.app, "dona@be.exemplo.com");
    const accept = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/organization/accept-invitation",
      headers: { cookie: donaCookie, origin: testConfig.baseUrl },
      payload: { invitationId: body.invitation.id },
    });
    expect(accept.statusCode).toBe(200);

    const memberships = await ctx.db.select().from(schema.member);
    expect(memberships).toHaveLength(1);
    expect(memberships[0]).toMatchObject({ organizationId: body.organization.id, role: "admin" });

    const relogin = await signIn(ctx.app, "dona@be.exemplo.com");
    const me = await ctx.app.inject({
      method: "GET",
      url: "/api/me",
      headers: { cookie: relogin },
    });
    expect(me.json()).toMatchObject({
      organization: { id: body.organization.id },
      membership: { role: "admin" },
    });
  });

  it("slug repetido devolve 409", async () => {
    const cookie = await superadminSession(ctx);
    await seedOrganization(ctx.db, { slug: "be-essence" });
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/superadmin/organizations",
      headers: { cookie },
      payload: newOrg,
    });
    expect(res.statusCode).toBe(409);
  });

  it("fuso desconhecido → 422 ao criar e ao editar; o fuso gravado não muda", async () => {
    const cookie = await superadminSession(ctx);
    const created = await ctx.app.inject({
      method: "POST",
      url: "/api/superadmin/organizations",
      headers: { cookie },
      payload: { ...newOrg, timezone: "Marte/Base_Alfa" },
    });
    expect(created.statusCode).toBe(422);

    const org = await seedOrganization(ctx.db, { slug: "outra" });
    const patch = await ctx.app.inject({
      method: "PATCH",
      url: `/api/superadmin/organizations/${org.id}`,
      headers: { cookie },
      payload: { timezone: "brasil" },
    });
    expect(patch.statusCode).toBe(422);
    const [row] = await ctx.db
      .select({ timezone: schema.organization.timezone })
      .from(schema.organization)
      .where(eq(schema.organization.id, org.id));
    expect(row?.timezone).toBe("America/Sao_Paulo");
  });

  it("lista, muda o plano com override e entra como, gravando audit_log", async () => {
    const cookie = await superadminSession(ctx);
    const a = await seedOrganization(ctx.db, { name: "Clínica A", plan: "essencial" });
    const admin = await memberSession(ctx, a.id, "admin@a.exemplo.com", "admin");
    const lastEventAt = new Date(Date.now() - 60_000);
    await schema.withOrg(ctx.db, a.id, async (tx) => {
      await tx.insert(schema.whatsappConnections).values([
        {
          organizationId: a.id,
          instanceName: "a1",
          phone: "5551999990000",
          status: "connected",
          createdAt: new Date(Date.now() - 2000),
        },
        { organizationId: a.id, instanceName: "a2", status: "disconnected" },
      ]);
      await tx.insert(schema.webhookEvents).values([
        {
          organizationId: a.id,
          source: "evolution",
          event: "messages.upsert",
          instance: "a1",
          payload: {},
          error: "boom",
          receivedAt: lastEventAt,
        },
        {
          organizationId: a.id,
          source: "evolution",
          event: "messages.upsert",
          instance: "a1",
          payload: {},
          error: "antigo",
          receivedAt: new Date(Date.now() - 2 * 86_400_000),
        },
      ]);
      await schema.seedPipelineRa15(tx, a.id);
    });

    const list = await ctx.app.inject({
      method: "GET",
      url: "/api/superadmin/organizations",
      headers: { cookie },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual([
      {
        id: a.id,
        name: "Clínica A",
        slug: expect.any(String),
        plan: "essencial",
        timezone: "America/Sao_Paulo",
        createdAt: expect.any(String),
        membersCount: 1,
        connectionStatus: "disconnected",
        connectionPhone: "5551999990000",
        lastEventAt: lastEventAt.toISOString(),
        errorsLast24h: 1,
      },
    ]);

    const detail = await ctx.app.inject({
      method: "GET",
      url: `/api/superadmin/organizations/${a.id}`,
      headers: { cookie },
    });
    expect(detail.statusCode).toBe(200);
    const d = detail.json();
    expect(d).toMatchObject({
      id: a.id,
      membersCount: 1,
      limits: { pipelines: 2, whatsappConnections: 1 },
      limitOverrides: {},
      members: [
        {
          userId: admin.userId,
          email: "admin@a.exemplo.com",
          role: "admin",
          active: true,
          createdAt: expect.any(String),
        },
      ],
      agents: [],
    });
    expect(
      d.connections.map((c: { instanceName: string; readOnly: boolean }) => [
        c.instanceName,
        c.readOnly,
      ]),
    ).toEqual([
      ["a1", false],
      ["a2", true],
    ]);
    expect(d.pipelines).toHaveLength(1);
    expect(d.pipelines[0].name).toBe("Atendimento Ana");
    expect(d.pipelines[0].stages[0]).toEqual({ key: "novo", name: expect.any(String) });

    const patch = await ctx.app.inject({
      method: "PATCH",
      url: `/api/superadmin/organizations/${a.id}`,
      headers: { cookie },
      payload: { plan: "profissional", limitOverrides: { users: 7 } },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json()).toMatchObject({
      plan: "profissional",
      limits: { users: 7, pipelines: 5 },
      limitOverrides: { users: 7 },
      membersCount: 1,
      pipelines: [expect.objectContaining({ name: "Atendimento Ana" })],
    });

    const enter = await ctx.app.inject({
      method: "POST",
      url: `/api/superadmin/organizations/${a.id}/enter`,
      headers: { cookie },
    });
    expect(enter.statusCode).toBe(200);

    const me = await ctx.app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
    expect(me.json()).toMatchObject({ user: { role: "superadmin" }, organization: { id: a.id } });

    const audit = await ctx.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.organizationId, a.id));
    expect(audit.map((r) => r.action).sort()).toEqual(["enter_org", "update_org"]);

    const leave = await ctx.app.inject({
      method: "POST",
      url: "/api/superadmin/leave",
      headers: { cookie },
    });
    expect(leave.statusCode).toBe(200);
    const after = await ctx.app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
    expect(after.json().organization).toBeNull();
  });

  it("valida o corpo (plano inválido → 422)", async () => {
    const cookie = await superadminSession(ctx);
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/superadmin/organizations",
      headers: { cookie },
      payload: { ...newOrg, plan: "ouro" },
    });
    expect(res.statusCode).toBe(422);
  });
});
