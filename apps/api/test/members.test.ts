import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, memberSession, seedOrganization, type TestContext } from "./helpers.ts";

let ctx: TestContext;
beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const invite = (cookie: string, email: string, role = "usuario") =>
  ctx.app.inject({
    method: "POST",
    url: "/api/org/invitations",
    headers: { cookie },
    payload: { email, role },
  });

describe("Configurações › Time", () => {
  it("usuario não pode convidar", async () => {
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const { cookie } = await memberSession(ctx, org.id, "u@exemplo.com", "usuario");
    expect((await invite(cookie, "novo@exemplo.com")).statusCode).toBe(403);
  });

  it("admin convida; o 3º usuário numa Essencial dá plan_limit pedindo Profissional", async () => {
    const org = await seedOrganization(ctx.db, { plan: "essencial" });
    const { cookie } = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");

    const ok = await invite(cookie, "segundo@exemplo.com");
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({
      email: "segundo@exemplo.com",
      role: "usuario",
      status: "pending",
    });
    expect(ctx.mails.some((m) => m.to === "segundo@exemplo.com")).toBe(true);

    const blocked = await invite(cookie, "terceiro@exemplo.com");
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toEqual({
      error: "plan_limit",
      limit: "users",
      requiredPlan: "profissional",
    });
  });

  it("convite repetido para o mesmo e-mail dá 409", async () => {
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const { cookie } = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    expect((await invite(cookie, "x@exemplo.com")).statusCode).toBe(201);
    expect((await invite(cookie, "X@exemplo.com")).statusCode).toBe(409);
  });

  it("lista membros e convites pendentes", async () => {
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const { cookie } = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    await invite(cookie, "pendente@exemplo.com");
    const res = await ctx.app.inject({
      method: "GET",
      url: "/api/org/members",
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.members).toEqual([
      expect.objectContaining({ email: "admin@exemplo.com", role: "admin", active: true }),
    ]);
    expect(body.invitations).toEqual([expect.objectContaining({ email: "pendente@exemplo.com" })]);
  });

  it("desativar membro impede o acesso àquela organização", async () => {
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    const user = await memberSession(ctx, org.id, "user@exemplo.com", "usuario");
    const [m] = await ctx.db
      .select()
      .from(schema.member)
      .where(eq(schema.member.userId, user.userId));
    if (!m) throw new Error("sem membro");

    const res = await ctx.app.inject({
      method: "PATCH",
      url: `/api/org/members/${m.id}`,
      headers: { cookie: admin.cookie },
      payload: { active: false },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ active: false });

    const me = await ctx.app.inject({
      method: "GET",
      url: "/api/me",
      headers: { cookie: user.cookie },
    });
    expect(me.json().organization).toBeNull();
    const blocked = await ctx.app.inject({
      method: "GET",
      url: "/api/org/members",
      headers: { cookie: user.cookie },
    });
    expect(blocked.statusCode).toBe(403);
  });

  it("admin não desativa a si mesmo", async () => {
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    const [m] = await ctx.db
      .select()
      .from(schema.member)
      .where(eq(schema.member.userId, admin.userId));
    const res = await ctx.app.inject({
      method: "PATCH",
      url: `/api/org/members/${m?.id}`,
      headers: { cookie: admin.cookie },
      payload: { active: false },
    });
    expect(res.statusCode).toBe(409);
  });

  it("GET /api/org traz plano só leitura e PATCH muda nome e fuso (admin)", async () => {
    const org = await seedOrganization(ctx.db, { name: "Antes", plan: "premium" });
    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    const user = await memberSession(ctx, org.id, "user@exemplo.com", "usuario");

    const get = await ctx.app.inject({
      method: "GET",
      url: "/api/org",
      headers: { cookie: user.cookie },
    });
    expect(get.json()).toMatchObject({
      name: "Antes",
      plan: "premium",
      planLabel: "Premium",
      usage: { users: 2 },
    });

    const denied = await ctx.app.inject({
      method: "PATCH",
      url: "/api/org",
      headers: { cookie: user.cookie },
      payload: { name: "Depois" },
    });
    expect(denied.statusCode).toBe(403);

    const patch = await ctx.app.inject({
      method: "PATCH",
      url: "/api/org",
      headers: { cookie: admin.cookie },
      payload: { name: "Depois", timezone: "America/Manaus", plan: "essencial" },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json()).toMatchObject({
      name: "Depois",
      timezone: "America/Manaus",
      plan: "premium",
    });
  });
});
