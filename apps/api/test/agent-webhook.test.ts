import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import * as schema from "@nexo/db";
import { createCipher } from "@nexo/db";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import {
  createTestApp,
  memberSession,
  seedOrganization,
  superadminSession,
  type TestContext,
  testConfig,
} from "./helpers.ts";

/**
 * Superadmin › Agentes: ligar a Ana ao n8n. Endereço só https; o segredo é gerado pelo Nexo,
 * sai uma vez, fica cifrado e não aparece em nenhuma resposta, auditoria ou log.
 */
let ctx: TestContext;
let sa: string;
let orgId: string;
let agentId: string;
const cipher = createCipher(testConfig.encryptionKey);
const URL_N8N = "https://n8n.exemplo.com/webhook/nexo-assumir";

beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp();
  sa = await superadminSession(ctx);
  orgId = (await seedOrganization(ctx.db, { plan: "profissional" })).id;
  const pipeline = await schema.withOrg(ctx.db, orgId, (tx) => schema.seedPipelineRa15(tx, orgId));
  agentId = (
    await call("POST", `/api/superadmin/organizations/${orgId}/agents`, {
      name: "Ana",
      pipelineId: pipeline.id,
    })
  ).json().id;
}, 120_000);
afterAll(() => ctx.close());

function call(method: "GET" | "POST" | "PATCH", url: string, payload?: unknown, cookie = sa) {
  return ctx.app.inject({
    method,
    url,
    headers: { cookie },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}
const agentUrl = () => `/api/superadmin/organizations/${orgId}/agents/${agentId}`;
const agentRow = async () =>
  (
    await schema.withSuperadmin(ctx.db, (tx) =>
      tx.select().from(schema.agents).where(eq(schema.agents.id, agentId)),
    )
  )[0];

describe("endereço do webhook", () => {
  it("só https, sem usuário e senha no endereço", async () => {
    for (const bad of [
      "http://n8n.exemplo.com/webhook/x",
      "n8n.exemplo.com/webhook/x",
      "https://usuario:senha@n8n.exemplo.com/webhook/x",
      `https://n8n.exemplo.com/${"a".repeat(500)}`,
    ]) {
      const res = await call("PATCH", agentUrl(), { webhookUrl: bad });
      expect(res.statusCode, bad).toBe(422);
    }
    const ok = await call("PATCH", agentUrl(), { webhookUrl: URL_N8N });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().webhook).toEqual({ url: URL_N8N, secretSet: false, ready: false });
    expect((await agentRow())?.webhookUrl).toBe(URL_N8N);

    const cleared = await call("PATCH", agentUrl(), { webhookUrl: null });
    expect(cleared.json().webhook).toEqual({ url: null, secretSet: false, ready: false });
  });
});

describe("segredo do webhook", () => {
  it("sai uma vez, fica cifrado e não volta em resposta, auditoria nem log", async () => {
    const logs: string[] = [];
    const logged = await buildApp(
      { db: ctx.db, config: testConfig, sendMail: async () => {}, evolution: null, uazapi: null },
      { logger: { level: "trace", stream: { write: (line: string) => logs.push(line) } } },
    );
    try {
      await call("PATCH", agentUrl(), { webhookUrl: URL_N8N });
      const res = await logged.inject({
        method: "POST",
        url: `${agentUrl()}/webhook-secret`,
        headers: { cookie: sa },
      });
      expect(res.statusCode).toBe(201);
      expect(res.headers["cache-control"]).toBe("no-store");
      const { secret } = res.json() as { secret: string };
      expect(secret).toMatch(/^nexo_wh_[A-Za-z0-9_-]{43}$/);

      const row = await agentRow();
      expect(row?.webhookSecretEncrypted).toMatch(/^v1:/);
      expect(row?.webhookSecretEncrypted).not.toContain(secret);
      expect(cipher.decrypt(row?.webhookSecretEncrypted ?? "")).toBe(secret);

      const listed = await call("GET", `/api/superadmin/organizations/${orgId}/agents`);
      expect(listed.json()[0].webhook).toEqual({ url: URL_N8N, secretSet: true, ready: true });
      const detail = await call("GET", `/api/superadmin/organizations/${orgId}`);
      const admin = await memberSession(ctx, orgId, "admin@exemplo.com", "admin");
      const orgView = await call("GET", "/api/org/agents", undefined, admin.cookie);
      // A organização vê que está ligado, mas não o endereço.
      expect(orgView.json()[0].webhook).toEqual({ url: null, secretSet: true, ready: true });
      const audits = await ctx.db.select().from(schema.auditLog);
      expect(audits.map((a) => a.action)).toContain("rotate_agent_webhook_secret");

      for (const text of [
        listed.body,
        detail.body,
        orgView.body,
        JSON.stringify(audits),
        logs.join("\n"),
      ]) {
        expect(text).not.toContain(secret);
        expect(text).not.toContain(row?.webhookSecretEncrypted ?? "-");
      }

      const again = await call("POST", `${agentUrl()}/webhook-secret`);
      expect(again.json().secret).not.toBe(secret);
      expect(cipher.decrypt((await agentRow())?.webhookSecretEncrypted ?? "")).toBe(
        again.json().secret,
      );
    } finally {
      await logged.close();
    }
  });
});

describe("testar ligação", () => {
  let server: Server;
  let received: { auth: string | undefined; body: Record<string, unknown> }[];
  let status: number;

  beforeEach(async () => {
    received = [];
    status = 200;
    server = createServer((req: IncomingMessage, res) => {
      let data = "";
      req.on("data", (chunk) => {
        data += chunk;
      });
      req.on("end", () => {
        received.push({ auth: req.headers.authorization, body: JSON.parse(data || "{}") });
        res.statusCode = status;
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  });
  afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

  /** Liga direto no banco ao n8n falso local (a rota só aceita https). */
  const linkToFake = async () => {
    const { secret } = (await call("POST", `${agentUrl()}/webhook-secret`)).json();
    const { port } = server.address() as AddressInfo;
    await schema.withSuperadmin(ctx.db, (tx) =>
      tx
        .update(schema.agents)
        .set({ webhookUrl: `http://127.0.0.1:${port}/webhook/nexo-assumir` })
        .where(eq(schema.agents.id, agentId)),
    );
    return secret as string;
  };

  it("envia o evento teste com o segredo, sem telefone e sem gravar aviso", async () => {
    const secret = await linkToFake();
    const res = await call("POST", `${agentUrl()}/webhook-test`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(received).toHaveLength(1);
    expect(received[0]?.auth).toBe(`Bearer ${secret}`);
    expect(received[0]?.body).toMatchObject({
      evento: "teste",
      telefone: null,
      atendimento_humano: null,
      por: null,
    });
    expect(res.body).not.toContain(secret);
    const notices = await schema.withSuperadmin(ctx.db, (tx) =>
      tx.select().from(schema.agentNotices),
    );
    expect(notices).toEqual([]);
  });

  it("n8n respondendo erro: diz o que houve sem expor endereço nem segredo", async () => {
    const secret = await linkToFake();
    status = 500;
    const res = await call("POST", `${agentUrl()}/webhook-test`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: false, error: "O n8n respondeu 500." });
    expect(res.body).not.toContain(secret);
    expect(res.body).not.toContain("127.0.0.1");
  });

  it("sem endereço ou sem segredo → 409 webhook_not_configured", async () => {
    let res = await call("POST", `${agentUrl()}/webhook-test`);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "webhook_not_configured" });
    await call("PATCH", agentUrl(), { webhookUrl: URL_N8N });
    res = await call("POST", `${agentUrl()}/webhook-test`);
    expect(res.json()).toEqual({ error: "webhook_not_configured" });
    expect(received).toEqual([]);
  });
});

describe("permissões", () => {
  it("só o superadmin liga o agente ao n8n", async () => {
    const admin = await memberSession(ctx, orgId, "dona@exemplo.com", "admin");
    for (const [method, url, payload] of [
      ["PATCH", agentUrl(), { webhookUrl: URL_N8N }],
      ["POST", `${agentUrl()}/webhook-secret`, undefined],
      ["POST", `${agentUrl()}/webhook-test`, undefined],
    ] as const) {
      const res = await call(method, url, payload, admin.cookie);
      expect(res.statusCode, url).toBe(403);
    }
    expect((await agentRow())?.webhookSecretEncrypted).toBeNull();
  });

  it("agente de outra organização → 404, sem mexer nele", async () => {
    const other = (await seedOrganization(ctx.db, { plan: "profissional" })).id;
    const res = await call(
      "POST",
      `/api/superadmin/organizations/${other}/agents/${agentId}/webhook-secret`,
    );
    expect(res.statusCode).toBe(404);
    expect((await agentRow())?.webhookSecretEncrypted).toBeNull();
  });
});
