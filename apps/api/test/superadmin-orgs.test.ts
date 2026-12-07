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
    const body = res.json();
    expect(body.organization).toMatchObject({
      name: "Be essence",
      slug: "be-essence",
      plan: "premium",
    });
    expect(body.invitation).toMatchObject({
      email: "dona@be.exemplo.com",
      role: "admin",
      status: "pending",
    });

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

  it("lista, muda o plano com override e entra como, gravando audit_log", async () => {
    const cookie = await superadminSession(ctx);
    const a = await seedOrganization(ctx.db, { name: "Clínica A", plan: "essencial" });

    const list = await ctx.app.inject({
      method: "GET",
      url: "/api/superadmin/organizations",
      headers: { cookie },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().organizations).toEqual([
      expect.objectContaining({ id: a.id, name: "Clínica A", plan: "essencial", members: 0 }),
    ]);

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
