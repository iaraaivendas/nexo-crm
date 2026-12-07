import * as schema from "@nexo/db";
import { withOrg } from "@nexo/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, memberSession, seedOrganization, type TestContext } from "./helpers.ts";

let ctx: TestContext;
beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

async function contactIn(orgId: string, name: string, phone: string) {
  const [c] = await withOrg(ctx.db, orgId, (tx) =>
    tx.insert(schema.contacts).values({ organizationId: orgId, name, phone }).returning(),
  );
  if (!c) throw new Error("contato não criado");
  return c;
}

describe("isolamento entre organizações", () => {
  it("o login já ativa a organização do membro", async () => {
    const a = await seedOrganization(ctx.db, { name: "Clínica A", plan: "premium" });
    const { cookie } = await memberSession(ctx, a.id, "ana@a.exemplo.com");
    const me = await ctx.app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
    expect(me.json()).toMatchObject({
      organization: { id: a.id, name: "Clínica A", plan: "premium", limits: { users: 10 } },
      membership: { role: "admin" },
    });
  });

  it("membro de A lê contato de A e recebe 404 no contato de B", async () => {
    const a = await seedOrganization(ctx.db, { name: "A" });
    const b = await seedOrganization(ctx.db, { name: "B" });
    const ca = await contactIn(a.id, "Contato A", "+5551900000001");
    const cb = await contactIn(b.id, "Contato B", "+5551900000002");
    const { cookie } = await memberSession(ctx, a.id, "membro@a.exemplo.com", "usuario");

    const own = await ctx.app.inject({
      method: "GET",
      url: `/api/org/contacts/${ca.id}`,
      headers: { cookie },
    });
    expect(own.statusCode).toBe(200);
    expect(own.json()).toMatchObject({ id: ca.id, name: "Contato A" });

    const other = await ctx.app.inject({
      method: "GET",
      url: `/api/org/contacts/${cb.id}`,
      headers: { cookie },
    });
    expect(other.statusCode).toBe(404);
  });

  it("rota de organização sem sessão devolve 401", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/org/contacts/qualquer" });
    expect(res.statusCode).toBe(401);
  });

  it("usuário sem organização recebe 403 no_organization", async () => {
    const a = await seedOrganization(ctx.db);
    const { cookie, userId } = await memberSession(ctx, a.id, "solto@exemplo.com");
    await ctx.db.update(schema.session).set({ activeOrganizationId: null });
    await ctx.db.delete(schema.member).where(eq(schema.member.userId, userId));
    const res = await ctx.app.inject({
      method: "GET",
      url: "/api/org/contacts/x",
      headers: { cookie },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "no_organization" });
  });
});
