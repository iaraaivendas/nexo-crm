import * as schema from "@nexo/db";
import type { EvolutionClient } from "@nexo/evolution";
import { type UazapiClient, UazapiError, type UazapiStatus } from "@nexo/uazapi";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  createTestApp,
  memberSession,
  seedOrganization,
  superadminSession,
  type TestContext,
  testConfig,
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

// ---------------------------------------------------------------------------------------------
// Uazapi
// ---------------------------------------------------------------------------------------------

const TOKEN = "TOKEN-SECRETO-DA-INSTANCIA";
const ADMIN_TOKEN = "ADMIN-TOKEN-SECRETO";
const PUBLIC_BASE = "https://crm.exemplo.com";
const QR_NA_STATUS = "data:image/png;base64,QR-DA-STATUS";
const QR_NO_CONNECT = "data:image/png;base64,QR-DO-CONNECT";

const idle: UazapiStatus = {
  state: "disconnected",
  connected: false,
  phone: null,
  profileName: null,
  qrcode: null,
  paircode: null,
};

const uazCalls: string[] = [];
const webhooks: { token: string; url: string }[] = [];
/** Status que a Uazapi devolve em `getStatus`, e o que devolve em `connect`. */
let uazStatus: UazapiStatus = idle;
let uazConnect: UazapiStatus = idle;
/** Erro que a próxima chamada de cada operação deve lançar (vale até o fim do teste). */
let uazFail: Partial<Record<"createInstance" | "getStatus" | "setWebhook", unknown>> = {};

function maybeFail(op: keyof typeof uazFail) {
  if (uazFail[op] !== undefined) throw uazFail[op];
}

const fakeUazapi = {
  async createInstance(name: string) {
    uazCalls.push(`createInstance:${name}`);
    maybeFail("createInstance");
    return { token: TOKEN };
  },
  async getStatus(token: string) {
    uazCalls.push(`getStatus:${token}`);
    maybeFail("getStatus");
    return uazStatus;
  },
  async connect(token: string) {
    uazCalls.push(`connect:${token}`);
    return uazConnect;
  },
  async deleteInstance(token: string) {
    uazCalls.push(`deleteInstance:${token}`);
  },
  async setWebhook(token: string, url: string) {
    uazCalls.push(`setWebhook:${token}`);
    maybeFail("setWebhook");
    webhooks.push({ token, url });
  },
} as unknown as UazapiClient;

const uazapiConfig = (over: Partial<typeof testConfig> = {}) => ({
  ...testConfig,
  publicWebhookBaseUrl: PUBLIC_BASE,
  uazapi: { baseUrl: "https://uazapi.exemplo.com", adminToken: ADMIN_TOKEN },
  ...over,
});

async function rebuild(overrides: Parameters<typeof createTestApp>[0]) {
  await ctx.close();
  ctx = await createTestApp(overrides);
}

const postConnection = (cookie: string, orgId: string, payload: Record<string, unknown>) =>
  ctx.app.inject({
    method: "POST",
    url: `/api/superadmin/organizations/${orgId}/connections`,
    headers: { cookie },
    payload,
  });

const createUazapi = (cookie: string, orgId: string, instanceName: string) =>
  postConnection(cookie, orgId, { provider: "uazapi", instanceName, mode: "create" });
const linkUazapi = (cookie: string, orgId: string, instanceName: string, token = TOKEN) =>
  postConnection(cookie, orgId, { provider: "uazapi", instanceName, mode: "link", token });

const allRows = () =>
  schema.withSuperadmin(ctx.db, (tx) => tx.select().from(schema.whatsappConnections));

const qrRequest = (cookie: string, id: string, method: "POST" | "GET" = "POST") =>
  ctx.app.inject({
    method,
    url: `/api/org/connections/${id}/${method === "POST" ? "connect" : "qr"}`,
    headers: { cookie },
  });

describe("conexões de WhatsApp pela Uazapi", () => {
  beforeEach(async () => {
    uazCalls.length = 0;
    webhooks.length = 0;
    uazFail = {};
    uazStatus = { ...idle };
    uazConnect = { ...idle, state: "connecting", qrcode: QR_NO_CONNECT };
    await rebuild({
      evolution: fakeEvolution,
      uazapi: fakeUazapi,
      config: uazapiConfig(),
    });
  });

  it("superadmin cria conexão Uazapi: instância criada, token cifrado, webhook configurado e token fora da resposta", async () => {
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "premium" });

    const res = await createUazapi(sa, org.id, "nexo-uazapi");

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      provider: "uazapi",
      instanceName: "nexo-uazapi",
      status: "disconnected",
      phone: null,
    });
    expect(uazCalls).toContain("createInstance:nexo-uazapi");
    expect(calls).toEqual([]); // nada foi para a Evolution

    const [row] = await allRows();
    expect(row).toMatchObject({ provider: "uazapi", apikeyEncrypted: null });
    expect(row?.credentialsEncrypted).toBeTruthy();
    expect(row?.credentialsEncrypted).not.toContain(TOKEN);
    expect(ctx.app.cipher.decrypt(row?.credentialsEncrypted ?? "")).toBe(TOKEN);
    const secret = ctx.app.cipher.decrypt(row?.webhookSecretEncrypted ?? "");
    expect(secret.length).toBeGreaterThanOrEqual(32);
    expect(row?.webhookSecretEncrypted).not.toContain(secret);

    // O aviso aponta para a conexão certa e leva o segredo gerado; o token vai só no cabeçalho.
    expect(webhooks).toEqual([
      { token: TOKEN, url: `${PUBLIC_BASE}/webhooks/uazapi/${row?.id}/${secret}` },
    ]);

    // Nem o token, nem o de administrador, nem o segredo saem na resposta ou na auditoria.
    for (const text of [res.body, JSON.stringify(res.json())]) {
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain(ADMIN_TOKEN);
      expect(text).not.toContain(secret);
    }
    const audits = await ctx.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.organizationId, org.id));
    expect(audits.map((a) => [a.action, a.data])).toEqual([
      ["create_connection", { provider: "uazapi", instanceName: "nexo-uazapi" }],
    ]);
    expect(JSON.stringify(audits)).not.toContain(TOKEN);
    expect(JSON.stringify(audits)).not.toContain(secret);

    // A lista da organização mostra o provedor e nenhuma credencial.
    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    const list = await ctx.app.inject({
      method: "GET",
      url: "/api/org/connections",
      headers: { cookie: admin.cookie },
    });
    expect(list.json()).toEqual([
      expect.objectContaining({ provider: "uazapi", instanceName: "nexo-uazapi" }),
    ]);
    expect(list.body).not.toMatch(/credentials|secret|token/i);
  });

  it("vincula instância Uazapi existente com o token: não cria nem apaga, grava estado e telefone", async () => {
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    uazStatus = {
      ...idle,
      state: "connected",
      connected: true,
      phone: "5551900000042",
      profileName: "Clínica",
    };

    const res = await linkUazapi(sa, org.id, "ja-existente");

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      provider: "uazapi",
      instanceName: "ja-existente",
      status: "connected",
      phone: "+5551900000042",
      profileName: "Clínica",
    });
    expect(uazCalls).toContain(`getStatus:${TOKEN}`);
    expect(uazCalls.some((c) => c.startsWith("createInstance"))).toBe(false);
    expect(uazCalls.some((c) => c.startsWith("deleteInstance"))).toBe(false);
    expect(webhooks).toHaveLength(1);
    expect(res.body).not.toContain(TOKEN);

    const [row] = await allRows();
    expect(ctx.app.cipher.decrypt(row?.credentialsEncrypted ?? "")).toBe(TOKEN);
    const audits = await ctx.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.organizationId, org.id));
    expect(audits.map((a) => [a.action, a.data])).toEqual([
      ["link_connection", { provider: "uazapi", instanceName: "ja-existente" }],
    ]);
    expect(JSON.stringify(audits)).not.toContain(TOKEN);
  });

  it("vincular instância Uazapi com token inválido → 422", async () => {
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "premium" });

    for (const status of [401, 404]) {
      uazFail = { getStatus: new UazapiError(status, null, null, `recusou ${TOKEN}`) };
      const res = await linkUazapi(sa, org.id, `invalida-${status}`);
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ error: "uazapi_invalid_instance" });
      expect(res.body).not.toContain(TOKEN);
    }
    expect(await allRows()).toEqual([]);
    expect(webhooks).toEqual([]);
  });

  it("corpo da Uazapi com token ausente, longo demais ou provedor desconhecido → 422 sem repetir o token", async () => {
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const huge = `T${"x".repeat(256)}`;

    const noToken = await postConnection(sa, org.id, {
      provider: "uazapi",
      instanceName: "sem-token",
      mode: "link",
    });
    expect(noToken.statusCode).toBe(422);
    expect(noToken.json().issues[0].path).toEqual(["token"]);

    const tooLong = await linkUazapi(sa, org.id, "token-longo", huge);
    expect(tooLong.statusCode).toBe(422);
    expect(tooLong.body).not.toContain(huge);

    const unknown = await postConnection(sa, org.id, {
      provider: "zapi",
      instanceName: "outro",
      mode: "create",
    });
    expect(unknown.statusCode).toBe(422);

    // Sem `provider` o corpo continua sendo o da Evolution, com o erro no mesmo campo de sempre.
    const evolution = await postConnection(sa, org.id, { instanceName: "!", mode: "link" });
    expect(evolution.statusCode).toBe(422);
    expect(evolution.json().issues[0].path).toEqual(["instanceName"]);
    expect(await allRows()).toEqual([]);
  });

  it("Uazapi sem configuração → 503", async () => {
    // Sem cliente da Uazapi.
    await rebuild({ evolution: fakeEvolution, uazapi: null, config: uazapiConfig() });
    const sa1 = await superadminSession(ctx);
    const org1 = await seedOrganization(ctx.db, { plan: "premium" });
    const noClient = await createUazapi(sa1, org1.id, "nexo-uazapi");
    expect(noClient.statusCode).toBe(503);
    expect(noClient.json()).toEqual({ error: "uazapi_not_configured" });
    const noClientLink = await linkUazapi(sa1, org1.id, "nexo-uazapi");
    expect(noClientLink.statusCode).toBe(503);

    // Com cliente, mas sem a URL pública para o aviso.
    await rebuild({
      evolution: fakeEvolution,
      uazapi: fakeUazapi,
      config: uazapiConfig({ publicWebhookBaseUrl: null }),
    });
    const sa2 = await superadminSession(ctx);
    const org2 = await seedOrganization(ctx.db, { plan: "premium" });
    const noBase = await createUazapi(sa2, org2.id, "nexo-uazapi");
    expect(noBase.statusCode).toBe(503);
    expect(noBase.json()).toEqual({ error: "uazapi_not_configured" });
    expect(uazCalls).toEqual([]);
    expect(await allRows()).toEqual([]);
  });

  it("criar sem token de administrador → 503", async () => {
    await rebuild({
      evolution: fakeEvolution,
      uazapi: fakeUazapi,
      config: uazapiConfig({ uazapi: { baseUrl: "https://uazapi.exemplo.com", adminToken: null } }),
    });
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "premium" });

    const res = await createUazapi(sa, org.id, "nexo-uazapi");
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: "uazapi_not_configured" });
    expect(uazCalls).toEqual([]);

    // Vincular não precisa do token de administrador: usa o da própria instância.
    const linked = await linkUazapi(sa, org.id, "nexo-uazapi");
    expect(linked.statusCode).toBe(201);
  });

  it("nome repetido → 409 instance_taken", async () => {
    const sa = await superadminSession(ctx);
    const a = await seedOrganization(ctx.db, { plan: "premium" });
    const b = await seedOrganization(ctx.db, { plan: "premium" });

    expect((await createUazapi(sa, a.id, "nome-igual")).statusCode).toBe(201);
    const again = await createUazapi(sa, b.id, "nome-igual");
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: "instance_taken" });
    // O nome é único entre os provedores: uma conexão da Evolution com o mesmo nome também conta.
    expect((await link(sa, b.id, "da-evolution")).statusCode).toBe(201);
    const crossed = await linkUazapi(sa, a.id, "da-evolution");
    expect(crossed.statusCode).toBe(409);
    expect(crossed.json()).toEqual({ error: "instance_taken" });
    // E nada foi criado na Uazapi para o nome repetido.
    expect(uazCalls.filter((c) => c.startsWith("createInstance"))).toEqual([
      "createInstance:nome-igual",
    ]);
  });

  it("limite do plano vale para a Uazapi", async () => {
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "essencial" });

    expect((await createUazapi(sa, org.id, "primeira")).statusCode).toBe(201);
    uazCalls.length = 0;
    const second = await createUazapi(sa, org.id, "segunda");
    expect(second.statusCode).toBe(403);
    expect(second.json()).toEqual({
      error: "plan_limit",
      limit: "whatsappConnections",
      requiredPlan: "profissional",
    });
    expect(uazCalls).toEqual([]); // o limite vale antes de gastar uma instância
    expect((await linkUazapi(sa, org.id, "terceira")).statusCode).toBe(403);
  });

  it("webhook que falha apaga a instância criada e a conexão → 502", async () => {
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    uazFail = { setWebhook: new UazapiError(500, null, null, `falhou ${TOKEN}`) };

    const res = await createUazapi(sa, org.id, "nexo-uazapi");
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({ error: "uazapi_webhook_failed" });
    expect(res.body).not.toContain(TOKEN);
    expect(uazCalls).toContain(`deleteInstance:${TOKEN}`);
    expect(await allRows()).toEqual([]);

    // Ao vincular, a instância é do cliente e continua lá: só a conexão some.
    uazCalls.length = 0;
    const linked = await linkUazapi(sa, org.id, "ja-existente");
    expect(linked.statusCode).toBe(502);
    expect(linked.json()).toEqual({ error: "uazapi_webhook_failed" });
    expect(uazCalls.some((c) => c.startsWith("deleteInstance"))).toBe(false);
    expect(await allRows()).toEqual([]);
    const audits = await ctx.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.organizationId, org.id));
    expect(audits).toEqual([]);
  });

  it("admin pede QR de conexão Uazapi e recebe a imagem", async () => {
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const conn = (await createUazapi(sa, org.id, "nexo-uazapi")).json();
    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    uazCalls.length = 0;

    // A instância já tem QR: devolve o dele, sem pedir outro.
    uazStatus = { ...idle, state: "connecting", qrcode: QR_NA_STATUS };
    const first = await qrRequest(admin.cookie, conn.id);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ status: "connecting", qrBase64: QR_NA_STATUS });
    expect(uazCalls).toEqual([`getStatus:${TOKEN}`]);
    expect((await allRows())[0]?.status).toBe("connecting");

    // Ainda sem QR: pede para conectar e devolve o QR que a Uazapi gerou.
    uazCalls.length = 0;
    uazStatus = { ...idle };
    const second = await qrRequest(admin.cookie, conn.id);
    expect(second.json()).toEqual({ status: "connecting", qrBase64: QR_NO_CONNECT });
    expect(uazCalls).toEqual([`getStatus:${TOKEN}`, `connect:${TOKEN}`]);

    // A consulta da tela (GET) mostra o QR, mas não muda o estado guardado.
    await schema.withSuperadmin(ctx.db, (tx) =>
      tx.update(schema.whatsappConnections).set({ status: "disconnected" }),
    );
    const polled = await qrRequest(admin.cookie, conn.id, "GET");
    expect(polled.statusCode).toBe(200);
    expect(polled.json()).toEqual({ status: "connecting", qrBase64: QR_NO_CONNECT });
    expect((await allRows())[0]?.status).toBe("disconnected");

    for (const body of [first.body, second.body, polled.body]) {
      expect(body).not.toContain(TOKEN);
    }
  });

  it("QR de conexão já conectada fecha com connected", async () => {
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const conn = (await createUazapi(sa, org.id, "nexo-uazapi")).json();
    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    uazStatus = { ...idle, state: "connected", connected: true, phone: "5551900000042" };
    uazCalls.length = 0;

    const res = await qrRequest(admin.cookie, conn.id, "GET");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "connected", qrBase64: null });
    expect(uazCalls).toEqual([`getStatus:${TOKEN}`]); // conectada não pede QR novo

    const [row] = await allRows();
    expect(row).toMatchObject({ status: "connected", phone: "+5551900000042" });
  });

  it("vendedor não pede QR", async () => {
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const conn = (await createUazapi(sa, org.id, "nexo-uazapi")).json();
    const seller = await memberSession(ctx, org.id, "vendedor@exemplo.com", "usuario");
    uazCalls.length = 0;

    expect((await qrRequest(seller.cookie, conn.id)).statusCode).toBe(403);
    expect((await qrRequest(seller.cookie, conn.id, "GET")).statusCode).toBe(403);
    expect(uazCalls).toEqual([]);
  });

  it("QR sem Uazapi configurada → 503; token que a Uazapi não reconhece → 422", async () => {
    const sa = await superadminSession(ctx);
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const conn = (await createUazapi(sa, org.id, "nexo-uazapi")).json();
    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");

    uazFail = { getStatus: new UazapiError(401, null, null) };
    const refused = await qrRequest(admin.cookie, conn.id);
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toEqual({ error: "uazapi_invalid_instance" });

    // Mesmo banco, app sem o cliente da Uazapi.
    await ctx.close();
    ctx = await createTestApp({ evolution: fakeEvolution, uazapi: null, config: uazapiConfig() });
    const org2 = await seedOrganization(ctx.db, { plan: "premium" });
    const [orphan] = await schema.withOrg(ctx.db, org2.id, (tx) =>
      tx
        .insert(schema.whatsappConnections)
        .values({
          organizationId: org2.id,
          instanceName: "sem-cliente",
          provider: "uazapi",
          credentialsEncrypted: ctx.app.cipher.encrypt(TOKEN),
        })
        .returning(),
    );
    const admin2 = await memberSession(ctx, org2.id, "admin2@exemplo.com", "admin");
    const res = await qrRequest(admin2.cookie, orphan?.id ?? "");
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: "uazapi_not_configured" });
  });
});
