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

  it("membro com papel desconhecido é tratado como usuario (403 em rota de admin)", async () => {
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const { cookie, userId } = await memberSession(ctx, org.id, "estranho@exemplo.com", "admin");
    await ctx.db
      .update(schema.member)
      .set({ role: "owner" })
      .where(eq(schema.member.userId, userId));
    const res = await ctx.app.inject({
      method: "GET",
      url: "/api/org/invitations",
      headers: { cookie },
    });
    expect(res.statusCode).toBe(403);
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

  it("convites simultâneos não passam do limite de pessoas do plano", async () => {
    // Essencial: 2 pessoas; a admin ocupa uma.
    const org = await seedOrganization(ctx.db, { plan: "essencial" });
    const { cookie } = await memberSession(ctx, org.id, "dona@exemplo.com", "admin");
    const res = await Promise.all(
      [1, 2, 3, 4, 5, 6, 7, 8].map((i) => invite(cookie, `p${i}@exemplo.com`)),
    );
    expect(res.filter((r) => r.statusCode === 201)).toHaveLength(1);
    const refused = res.filter((r) => r.statusCode !== 201);
    expect(refused).toHaveLength(7);
    for (const r of refused) expect(r.json()).toMatchObject({ error: "plan_limit" });
  });

  it("reativar membro e convidar ao mesmo tempo não passam do limite", async () => {
    const org = await seedOrganization(ctx.db, { plan: "essencial" });
    const admin = await memberSession(ctx, org.id, "dona@exemplo.com", "admin");
    const user = await memberSession(ctx, org.id, "inativo@exemplo.com", "usuario");
    await ctx.db
      .update(schema.member)
      .set({ active: false })
      .where(eq(schema.member.userId, user.userId));
    const [m] = await ctx.db
      .select()
      .from(schema.member)
      .where(eq(schema.member.userId, user.userId));
    if (!m) throw new Error("sem membro");

    const [reactivate, ...invited] = await Promise.all([
      ctx.app.inject({
        method: "PATCH",
        url: `/api/org/members/${m.id}`,
        headers: { cookie: admin.cookie },
        payload: { active: true },
      }),
      ...[1, 2, 3, 4, 5].map((i) => invite(admin.cookie, `novo${i}@exemplo.com`)),
    ]);
    const all = [reactivate, ...invited];
    const ok = all.filter((r) => r.statusCode < 300);
    const refused = all.filter((r) => r.statusCode >= 300);
    expect(ok).toHaveLength(1);
    expect(refused).toHaveLength(5);
    for (const r of refused) expect(r.json()).toMatchObject({ error: "plan_limit" });
  });

  it("convite repetido para o mesmo e-mail dá 409", async () => {
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const { cookie } = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    expect((await invite(cookie, "x@exemplo.com")).statusCode).toBe(201);
    expect((await invite(cookie, "X@exemplo.com")).statusCode).toBe(409);
  });

  it("lista membros (ativos primeiro) e, só para admin, os convites pendentes", async () => {
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const admin = await memberSession(ctx, org.id, "zeca@exemplo.com", "admin");
    const ana = await memberSession(ctx, org.id, "ana@exemplo.com", "usuario");
    await ctx.db
      .update(schema.member)
      .set({ active: false })
      .where(eq(schema.member.userId, ana.userId));
    const bia = await memberSession(ctx, org.id, "bia@exemplo.com", "usuario");
    for (const [id, name] of [
      [admin.userId, "Zeca"],
      [ana.userId, "Ana"],
      [bia.userId, "Bia"],
    ] as const) {
      await ctx.db.update(schema.user).set({ name }).where(eq(schema.user.id, id));
    }
    await invite(admin.cookie, "pendente@exemplo.com");

    const res = await ctx.app.inject({
      method: "GET",
      url: "/api/org/members",
      headers: { cookie: bia.cookie },
    });
    expect(res.statusCode).toBe(200);
    const members = res.json() as Record<string, unknown>[];
    expect(members.map((m) => [m.email, m.active])).toEqual([
      ["bia@exemplo.com", true],
      ["zeca@exemplo.com", true],
      ["ana@exemplo.com", false],
    ]);
    expect(members[1]).toEqual({
      id: expect.any(String),
      userId: admin.userId,
      name: expect.any(String),
      email: "zeca@exemplo.com",
      role: "admin",
      active: true,
      createdAt: expect.any(String),
    });

    const list = (cookie: string) =>
      ctx.app.inject({ method: "GET", url: "/api/org/invitations", headers: { cookie } });
    expect((await list(bia.cookie)).statusCode).toBe(403);
    const invitations = await list(admin.cookie);
    expect(invitations.statusCode).toBe(200);
    expect(invitations.json()).toEqual([
      {
        id: expect.any(String),
        email: "pendente@exemplo.com",
        role: "usuario",
        status: "pending",
        expiresAt: expect.any(String),
        createdAt: expect.any(String),
      },
    ]);
  });

  it("admin cancela convite com DELETE; outro id dá 404", async () => {
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const { cookie } = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    const created = (await invite(cookie, "sai@exemplo.com")).json();
    const del = (id: string) =>
      ctx.app.inject({ method: "DELETE", url: `/api/org/invitations/${id}`, headers: { cookie } });
    expect((await del(created.id)).statusCode).toBe(204);
    const after = await ctx.app.inject({
      method: "GET",
      url: "/api/org/invitations",
      headers: { cookie },
    });
    expect(after.json()).toEqual([]);
    expect((await del("nao-existe")).statusCode).toBe(404);
  });

  it("prévia pública do convite: sem sessão; vencido aparece como cancelado; 404 sem convite", async () => {
    const org = await seedOrganization(ctx.db, { name: "Be essence", plan: "premium" });
    const { cookie } = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    const created = (await invite(cookie, "novo@exemplo.com", "admin")).json();
    const preview = (id: string) =>
      ctx.app.inject({ method: "GET", url: `/api/invitations/${id}` });

    const ok = await preview(created.id);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({
      id: created.id,
      email: "novo@exemplo.com",
      organizationName: "Be essence",
      role: "admin",
      status: "pending",
      expiresAt: expect.any(String),
    });

    await ctx.db
      .update(schema.invitation)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.invitation.id, created.id));
    expect((await preview(created.id)).json().status).toBe("canceled");
    expect((await preview("nao-existe")).statusCode).toBe(404);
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
    expect(res.json()).toMatchObject({
      active: false,
      email: "user@exemplo.com",
      userId: user.userId,
    });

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
    expect(res.json()).toEqual({ error: "self" });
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
