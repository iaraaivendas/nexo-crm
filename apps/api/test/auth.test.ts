import { randomUUID } from "node:crypto";
import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedSuperadmin } from "../scripts/seed-superadmin.ts";
import {
  createTestApp,
  memberSession,
  SUPERADMIN_EMAIL,
  seedInvitation,
  seedOrganization,
  signIn,
  signUp,
  type TestContext,
  testConfig,
} from "./helpers.ts";

let ctx: TestContext;
beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

describe("autenticação", () => {
  it("cadastro sem convite é recusado", async () => {
    const res = await signUp(ctx.app, "intruso@exemplo.com");
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
  });

  it("cadastro com convite pendente, login e /api/me", async () => {
    const org = await seedOrganization(ctx.db);
    await seedInvitation(ctx.db, org.id, "convidada@exemplo.com");
    const up = await signUp(ctx.app, "convidada@exemplo.com", "Convidada");
    expect(up.statusCode).toBe(200);

    const cookie = await signIn(ctx.app, "convidada@exemplo.com");
    expect(cookie).toContain("better-auth.session_token");

    const me = await ctx.app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      user: { email: "convidada@exemplo.com", name: "Convidada", role: "user" },
      organization: null,
      membership: null,
    });
  });

  it("/api/me sem sessão devolve 401", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/me" });
    expect(res.statusCode).toBe(401);
  });

  it("seed do superadmin cria o usuário com papel superadmin e manda link de senha", async () => {
    await seedSuperadmin(ctx.app, SUPERADMIN_EMAIL);
    const reset = ctx.mails.find((m) => m.to === SUPERADMIN_EMAIL);
    expect(reset?.subject).toContain("Redefinir");

    const again = await seedSuperadmin(ctx.app, SUPERADMIN_EMAIL);
    expect(again.created).toBe(false);
    expect(again.role).toBe("superadmin");
  });
});

describe("superfície do Better Auth", () => {
  it("rotas fora da lista dão 404 e não mudam plano, membros nem a organização", async () => {
    const org = await seedOrganization(ctx.db);
    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    const other = await memberSession(ctx, org.id, "outra@exemplo.com", "admin");
    const call = (method: "GET" | "POST", path: string, payload?: Record<string, unknown>) =>
      ctx.app.inject({
        method,
        url: `/api/auth/${path}`,
        headers: { cookie: admin.cookie, origin: testConfig.baseUrl },
        ...(payload ? { payload } : {}),
      });
    const blocked = [
      call("POST", "organization/update", {
        organizationId: org.id,
        data: { plan: "premium", limitOverrides: { users: 999 } },
      }),
      call("POST", "organization/delete", { organizationId: org.id }),
      call("POST", "organization/invite-member", {
        organizationId: org.id,
        email: "intrusa@exemplo.com",
        role: "admin",
      }),
      call("POST", "organization/remove-member", {
        organizationId: org.id,
        memberIdOrEmail: "outra@exemplo.com",
      }),
      call("POST", "organization/update-member-role", {
        organizationId: org.id,
        memberId: other.userId,
        role: "usuario",
      }),
      call("POST", "organization/set-active", { organizationId: org.id }),
      call("GET", "organization/list"),
      call("POST", "organization/create", { name: "Nova", slug: "nova-org" }),
      call("POST", "admin/impersonate-user", { userId: other.userId }),
    ];
    for (const res of await Promise.all(blocked)) {
      expect(res.statusCode, res.body).toBe(404);
    }
    const [after] = await ctx.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, org.id));
    expect(after?.plan).toBe("essencial");
    expect(after?.limitOverrides ?? null).toBeNull();
    const members = await ctx.db
      .select()
      .from(schema.member)
      .where(eq(schema.member.organizationId, org.id));
    expect(members).toHaveLength(2);
  });

  it("redefinir a senha derruba as sessões abertas", async () => {
    const org = await seedOrganization(ctx.db);
    const { cookie } = await memberSession(ctx, org.id, "dra@exemplo.com", "usuario");
    expect(
      (await ctx.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).statusCode,
    ).toBe(200);

    await ctx.app.inject({
      method: "POST",
      url: "/api/auth/request-password-reset",
      headers: { origin: testConfig.baseUrl },
      payload: { email: "dra@exemplo.com", redirectTo: "/recuperar-senha" },
    });
    const mail = ctx.mails.find(
      (m) => m.to === "dra@exemplo.com" && m.subject.includes("Redefinir"),
    );
    const token = mail?.text.match(/reset-password\/([^?\s]+)/)?.[1];
    expect(token).toBeTruthy();
    const reset = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/reset-password",
      headers: { origin: testConfig.baseUrl },
      payload: { token, newPassword: "outra-senha-forte-123" },
    });
    expect(reset.statusCode).toBe(200);

    const me = await ctx.app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
    expect(me.statusCode).toBe(401);
  });

  it("o e-mail do superadmin só se cadastra sem convite enquanto não há superadmin", async () => {
    await ctx.db.insert(schema.user).values({
      id: randomUUID(),
      name: "Plataforma",
      email: "plataforma@exemplo.com",
      emailVerified: true,
      role: "superadmin",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const res = await signUp(ctx.app, SUPERADMIN_EMAIL);
    expect(res.statusCode).toBe(403);
  });

  it("seed não promove uma conta que já existe sem ser superadmin", async () => {
    const up = await signUp(ctx.app, SUPERADMIN_EMAIL);
    expect(up.statusCode).toBe(200);
    await expect(seedSuperadmin(ctx.app, SUPERADMIN_EMAIL)).rejects.toThrow(/já existe/i);
    const [u] = await ctx.db
      .select({ role: schema.user.role })
      .from(schema.user)
      .where(eq(schema.user.email, SUPERADMIN_EMAIL));
    expect(u?.role).toBe("user");
  });
});
