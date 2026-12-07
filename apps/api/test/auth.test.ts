import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedSuperadmin } from "../scripts/seed-superadmin.ts";
import {
  createTestApp,
  SUPERADMIN_EMAIL,
  seedInvitation,
  seedOrganization,
  signIn,
  signUp,
  type TestContext,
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
