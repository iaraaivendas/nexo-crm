import * as schema from "@nexo/db";
import type { EvolutionClient } from "@nexo/evolution";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  createTestApp,
  memberSession,
  seedOrganization,
  superadminSession,
  type TestContext,
} from "./helpers.ts";

const calls: string[] = [];
const fakeEvolution = {
  async getConnectionState() {
    calls.push("getConnectionState");
    return "open";
  },
  async fetchInstance(name: string) {
    calls.push(`fetchInstance:${name}`);
    return {
      apikey: "APIKEY-SECRETA-DA-INSTANCIA",
      phone: "+5551900000099",
      profileName: "Clínica",
    };
  },
  async createInstance(name: string) {
    calls.push(`createInstance:${name}`);
    return { instance: name, apikey: "APIKEY-NOVA" };
  },
  async getQrCode() {
    calls.push("getQrCode");
    return { base64: "data:image/png;base64,QR" };
  },
  async setInstanceWebhook(name: string) {
    calls.push(`setInstanceWebhook:${name}`);
  },
} as unknown as EvolutionClient;

let ctx: TestContext;
beforeEach(async () => {
  if (ctx) await ctx.close();
  calls.length = 0;
  ctx = await createTestApp({ evolution: fakeEvolution });
});
afterAll(() => ctx.close());

const link = (cookie: string, orgId: string, instanceName: string, mode = "link") =>
  ctx.app.inject({
    method: "POST",
    url: `/api/superadmin/organizations/${orgId}/connections`,
    headers: { cookie },
    payload: { instanceName, mode },
  });

describe("conexões de WhatsApp", () => {
  it("vincula instância existente sem tocar no webhook dela; a 2ª numa Essencial dá plan_limit", async () => {
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "essencial" });

    const first = await link(sa, org.id, "be-essence");
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({
      instanceName: "be-essence",
      phone: "+5551900000099",
      status: "connected",
    });
    expect(calls).not.toContain("setInstanceWebhook:be-essence");

    const second = await link(sa, org.id, "outra");
    expect(second.statusCode).toBe(403);
    expect(second.json()).toEqual({
      error: "plan_limit",
      limit: "whatsappConnections",
      requiredPlan: "profissional",
    });
  });

  it("a apikey fica cifrada no banco e nunca aparece nas respostas", async () => {
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const created = await link(sa, org.id, "be-essence");
    expect(created.body).not.toContain("APIKEY-SECRETA");
    expect(created.body).not.toContain("apikey");

    const [row] = await schema.withSuperadmin(ctx.db, (tx) =>
      tx.select().from(schema.whatsappConnections),
    );
    expect(row?.apikeyEncrypted).toBeTruthy();
    expect(row?.apikeyEncrypted).not.toContain("APIKEY-SECRETA");

    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    const list = await ctx.app.inject({
      method: "GET",
      url: "/api/org/connections",
      headers: { cookie: admin.cookie },
    });
    expect(list.statusCode).toBe(200);
    expect(list.body).not.toContain("APIKEY");
    expect(list.body).not.toContain("apikey");
    expect(list.json()).toEqual([
      expect.objectContaining({
        instanceName: "be-essence",
        status: "connected",
        phone: "+5551900000099",
      }),
    ]);
  });

  it("instância já vinculada a outra organização dá 409", async () => {
    const sa = await superadminSession(ctx);
    const a = await seedOrganization(ctx.db, { plan: "premium" });
    const b = await seedOrganization(ctx.db, { plan: "premium" });
    expect((await link(sa, a.id, "be-essence")).statusCode).toBe(201);
    expect((await link(sa, b.id, "be-essence")).statusCode).toBe(409);
  });

  it("admin pede QR (estado vira conectando); usuario recebe 403", async () => {
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const conn = (await link(sa, org.id, "nova", "create")).json();
    expect(calls).toContain("createInstance:nova");

    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    const user = await memberSession(ctx, org.id, "user@exemplo.com", "usuario");

    const denied = await ctx.app.inject({
      method: "POST",
      url: `/api/org/connections/${conn.id}/connect`,
      headers: { cookie: user.cookie },
    });
    expect(denied.statusCode).toBe(403);

    const qr = await ctx.app.inject({
      method: "POST",
      url: `/api/org/connections/${conn.id}/connect`,
      headers: { cookie: admin.cookie },
    });
    expect(qr.statusCode).toBe(200);
    expect(qr.json()).toEqual({ status: "connecting", qrBase64: "data:image/png;base64,QR" });

    const list = await ctx.app.inject({
      method: "GET",
      url: "/api/org/connections",
      headers: { cookie: admin.cookie },
    });
    expect(list.json()[0]).toMatchObject({ status: "connecting", readOnly: false });
  });

  it("conexão além do limite do plano fica só leitura e não pode ser conectada", async () => {
    const org = await seedOrganization(ctx.db, { plan: "essencial" });
    const [first, second] = await schema.withOrg(ctx.db, org.id, (tx) =>
      tx
        .insert(schema.whatsappConnections)
        .values([
          {
            organizationId: org.id,
            instanceName: "antiga",
            createdAt: new Date(Date.now() - 1000),
          },
          { organizationId: org.id, instanceName: "excedente" },
        ])
        .returning(),
    );
    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    const list = await ctx.app.inject({
      method: "GET",
      url: "/api/org/connections",
      headers: { cookie: admin.cookie },
    });
    expect(
      list
        .json()
        .map((c: { instanceName: string; readOnly: boolean }) => [c.instanceName, c.readOnly]),
    ).toEqual([
      ["antiga", false],
      ["excedente", true],
    ]);
    const connect = (id: string | undefined) =>
      ctx.app.inject({
        method: "POST",
        url: `/api/org/connections/${id}/connect`,
        headers: { cookie: admin.cookie },
      });
    const blocked = await connect(second?.id);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toEqual({ error: "read_only" });
    expect((await connect(first?.id)).statusCode).toBe(200);
  });
});
