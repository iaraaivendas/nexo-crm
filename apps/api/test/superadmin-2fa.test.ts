import { randomUUID } from "node:crypto";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cookieFrom,
  createTestApp,
  memberSession,
  PASSWORD,
  SUPERADMIN_EMAIL,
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

const ENABLE = "/api/auth/two-factor/enable";
const VERIFY_TOTP = "/api/auth/two-factor/verify-totp";
const VERIFY_BACKUP = "/api/auth/two-factor/verify-backup-code";
const ORGS = "/api/superadmin/organizations";
const HOUR = 60 * 60 * 1000;

function get(url: string, cookie: string) {
  return ctx.app.inject({ method: "GET", url, headers: { cookie } });
}

function post(url: string, cookie: string, payload: Record<string, unknown>) {
  return ctx.app.inject({
    method: "POST",
    url,
    headers: { cookie, origin: testConfig.baseUrl },
    payload,
  });
}

/** Superadmin recém-criado, ainda sem segundo fator (o helper comum já liga a flag). */
async function superadminWithout2fa(): Promise<string> {
  await signUp(ctx.app, SUPERADMIN_EMAIL, "Matheus");
  await ctx.db
    .update(schema.user)
    .set({ role: "superadmin" })
    .where(eq(schema.user.email, SUPERADMIN_EMAIL));
  return signIn(ctx.app, SUPERADMIN_EMAIL);
}

/** Token da sessão guardado no cookie assinado (`token.assinatura`). */
function sessionToken(cookie: string): string {
  const raw = cookie
    .split("; ")
    .find((c) => c.startsWith("better-auth.session_token="))
    ?.slice("better-auth.session_token=".length);
  if (!raw) throw new Error("cookie sem sessão");
  const token = decodeURIComponent(raw).split(".")[0];
  if (!token) throw new Error("cookie sem token");
  return token;
}

/** Código atual do app autenticador para o segredo do totpURI. */
function codeFor(totpURI: string): Promise<string> {
  const secret = new URL(totpURI).searchParams.get("secret");
  if (!secret) throw new Error("totpURI sem secret");
  return createOTP(base32.decode(secret)).totp();
}

/** Liga o segundo fator (enable + verify-totp) e devolve o cookie da sessão nova. */
async function enroll(cookie: string) {
  const res = await post(ENABLE, cookie, { password: PASSWORD });
  expect(res.statusCode).toBe(200);
  const { totpURI, backupCodes } = res.json() as { totpURI: string; backupCodes: string[] };
  const ok = await post(VERIFY_TOTP, cookie, { code: await codeFor(totpURI) });
  expect(ok.statusCode).toBe(200);
  return { cookie: cookieFrom(ok), totpURI, backupCodes };
}

/** Senha certa com segundo fator ligado: devolve só o cookie pendente (sem sessão). */
async function pendingLogin(): Promise<string> {
  const res = await ctx.app.inject({
    method: "POST",
    url: "/api/auth/sign-in/email",
    headers: { origin: testConfig.baseUrl },
    payload: { email: SUPERADMIN_EMAIL, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ twoFactorRedirect: true });
  return cookieFrom(res);
}

describe("superadmin › segundo fator", () => {
  it("superadmin sem segundo fator → 403 two_factor_required nas rotas de superadmin", async () => {
    const cookie = await superadminWithout2fa();
    for (const url of [ORGS, "/api/superadmin/health"]) {
      const res = await get(url, cookie);
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ error: "two_factor_required" });
    }
  });

  it("superadmin sem segundo fator não entra em organização (sessão com org ativa → 403 no_organization)", async () => {
    const org = await seedOrganization(ctx.db);
    const cookie = await superadminWithout2fa();
    await ctx.db.update(schema.session).set({ activeOrganizationId: org.id });
    const res = await get("/api/org/pipelines", cookie);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "no_organization" });
    const me = await get("/api/me", cookie);
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ organization: null, membership: null });
  });

  it("cadastro: enable com senha devolve totpURI (issuer Nexo CRM) e 10 códigos; código errado → 401; certo → rotas de superadmin 200 e /api/me com twoFactorEnabled true", async () => {
    const cookie = await superadminWithout2fa();
    const res = await post(ENABLE, cookie, { password: PASSWORD });
    expect(res.statusCode).toBe(200);
    const { totpURI, backupCodes } = res.json() as { totpURI: string; backupCodes: string[] };
    expect(totpURI).toMatch(/^otpauth:\/\/totp\//);
    expect(new URL(totpURI).searchParams.get("issuer")).toBe("Nexo CRM");
    expect(backupCodes).toHaveLength(10);

    const code = await codeFor(totpURI);
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
    const bad = await post(VERIFY_TOTP, cookie, { code: wrong });
    expect(bad.statusCode).toBe(401);
    expect((await get(ORGS, cookie)).statusCode).toBe(403);

    const ok = await post(VERIFY_TOTP, cookie, { code });
    expect(ok.statusCode).toBe(200);
    const fresh = cookieFrom(ok);
    expect((await get(ORGS, fresh)).statusCode).toBe(200);
    const me = await get("/api/me", fresh);
    expect(me.statusCode).toBe(200);
    expect(me.json().user).toMatchObject({ email: SUPERADMIN_EMAIL, twoFactorEnabled: true });
  });

  it("enable chamado duas vezes antes de confirmar: a segunda funciona e só o último segredo vale", async () => {
    const cookie = await superadminWithout2fa();
    const first = await post(ENABLE, cookie, { password: PASSWORD });
    expect(first.statusCode).toBe(200);
    const second = await post(ENABLE, cookie, { password: PASSWORD });
    expect(second.statusCode).toBe(200);
    const firstUri = first.json().totpURI as string;
    const secondUri = second.json().totpURI as string;
    expect(secondUri).not.toBe(firstUri);

    const stale = await post(VERIFY_TOTP, cookie, { code: await codeFor(firstUri) });
    expect(stale.statusCode).toBe(401);
    const ok = await post(VERIFY_TOTP, cookie, { code: await codeFor(secondUri) });
    expect(ok.statusCode).toBe(200);
    expect((await get(ORGS, cookieFrom(ok))).statusCode).toBe(200);
  });

  it("login com segundo fator: sign-in devolve twoFactorRedirect e nenhuma sessão (/api/me 401); verify-totp com o cookie pendente cria a sessão", async () => {
    const { totpURI } = await enroll(await superadminWithout2fa());
    const pending = await pendingLogin();
    expect((await get("/api/me", pending)).statusCode).toBe(401);

    const ok = await post(VERIFY_TOTP, pending, { code: await codeFor(totpURI) });
    expect(ok.statusCode).toBe(200);
    const session = cookieFrom(ok);
    expect((await get("/api/me", session)).statusCode).toBe(200);
    expect((await get(ORGS, session)).statusCode).toBe(200);
  });

  it("código reserva entra no lugar do código do app, uma vez só", async () => {
    const { backupCodes } = await enroll(await superadminWithout2fa());
    const code = backupCodes[0];

    const ok = await post(VERIFY_BACKUP, await pendingLogin(), { code });
    expect(ok.statusCode).toBe(200);
    expect((await get(ORGS, cookieFrom(ok))).statusCode).toBe(200);

    const again = await post(VERIFY_BACKUP, await pendingLogin(), { code });
    expect(again.statusCode).toBe(401);
  });

  it("trustDevice é ignorado: depois do código, o próximo login pede o código de novo", async () => {
    const { totpURI, backupCodes } = await enroll(await superadminWithout2fa());
    const viaApp = await post(VERIFY_TOTP, await pendingLogin(), {
      code: await codeFor(totpURI),
      trustDevice: true,
    });
    const viaBackup = await post(VERIFY_BACKUP, await pendingLogin(), {
      code: backupCodes[1],
      trustDevice: true,
    });
    for (const verified of [viaApp, viaBackup]) {
      expect(verified.statusCode).toBe(200);
      const again = await ctx.app.inject({
        method: "POST",
        url: "/api/auth/sign-in/email",
        headers: { cookie: cookieFrom(verified), origin: testConfig.baseUrl },
        payload: { email: SUPERADMIN_EMAIL, password: PASSWORD },
      });
      expect(again.statusCode).toBe(200);
      expect(again.json()).toMatchObject({ twoFactorRedirect: true });
    }
  });

  it("enable sem a senha certa → 400 e nada muda", async () => {
    const cookie = await superadminWithout2fa();
    const res = await post(ENABLE, cookie, { password: "senha-errada-123" });
    expect(res.statusCode).toBe(400);
    expect(await ctx.db.select().from(schema.twoFactor)).toHaveLength(0);
    const [u] = await ctx.db
      .select()
      .from(schema.user)
      .where(eq(schema.user.email, SUPERADMIN_EMAIL));
    expect(u?.twoFactorEnabled).toBe(false);
  });

  it("sessão de superadmin com mais de 24 h é revogada: 401 e a linha some", async () => {
    const cookie = await superadminSession(ctx);
    const [u] = await ctx.db
      .select()
      .from(schema.user)
      .where(eq(schema.user.email, SUPERADMIN_EMAIL));
    if (!u) throw new Error("sem superadmin");
    const ageSession = (hours: number) =>
      ctx.db
        .update(schema.session)
        .set({ createdAt: new Date(Date.now() - hours * HOUR) })
        .where(eq(schema.session.userId, u.id));

    const thisSession = () =>
      ctx.db
        .select()
        .from(schema.session)
        .where(eq(schema.session.token, sessionToken(cookie)));

    await ageSession(23);
    expect((await get(ORGS, cookie)).statusCode).toBe(200);
    expect(await thisSession()).toHaveLength(1);

    await ageSession(25);
    expect((await get(ORGS, cookie)).statusCode).toBe(401);
    // a sessão deste cookie some do banco (o cadastro abriu outra, que não foi usada)
    expect(await thisSession()).toHaveLength(0);
  });

  it("sessão de membro com 25 h continua valendo", async () => {
    const org = await seedOrganization(ctx.db);
    const { cookie, userId } = await memberSession(ctx, org.id, "admin@a.exemplo.com", "admin");
    await ctx.db
      .update(schema.session)
      .set({ createdAt: new Date(Date.now() - 25 * HOUR) })
      .where(eq(schema.session.userId, userId));
    expect((await get("/api/me", cookie)).statusCode).toBe(200);
  });

  it("escrita do superadmin dentro da organização entra na auditoria; leitura e escrita de admin comum não", async () => {
    const org = await seedOrganization(ctx.db);
    const cookie = await superadminSession(ctx);
    const enter = await post(`/api/superadmin/organizations/${org.id}/enter`, cookie, {});
    expect(enter.statusCode).toBe(200);

    const created = await post("/api/org/pipelines", cookie, { name: "Funil do superadmin" });
    expect(created.statusCode).toBe(201);
    const writes = () =>
      ctx.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "superadmin_write"));
    await vi.waitFor(async () => {
      const rows = await writes();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        organizationId: org.id,
        data: { method: "POST", route: "/api/org/pipelines", params: {} },
      });
    });

    expect((await get("/api/org/pipelines", cookie)).statusCode).toBe(200);
    const admin = await memberSession(ctx, org.id, "admin@a.exemplo.com", "admin");
    const own = await post("/api/org/pipelines", admin.cookie, { name: "Funil da clínica" });
    expect(own.statusCode).toBe(201);
    // tempo para um gancho de resposta gravar, se fosse gravar
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await writes()).toHaveLength(1);
  });

  it("auditoria do superadmin vem antes da escrita: vale mesmo sem resposta de sucesso (aqui, 404), com o id do registro", async () => {
    const org = await seedOrganization(ctx.db);
    const cookie = await superadminSession(ctx);
    expect(
      (await post(`/api/superadmin/organizations/${org.id}/enter`, cookie, {})).statusCode,
    ).toBe(200);
    const id = randomUUID();
    const res = await ctx.app.inject({
      method: "PATCH",
      url: `/api/org/contacts/${id}`,
      headers: { cookie, origin: testConfig.baseUrl },
      payload: { name: "Outro nome" },
    });
    expect(res.statusCode).toBe(404);
    const rows = await ctx.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "superadmin_write"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organizationId: org.id,
      data: { method: "PATCH", route: "/api/org/contacts/:id", params: { id } },
    });
  });

  it("two-factor/disable não existe para o navegador (404)", async () => {
    const { cookie } = await enroll(await superadminWithout2fa());
    const res = await post("/api/auth/two-factor/disable", cookie, { password: PASSWORD });
    expect(res.statusCode).toBe(404);
    const [u] = await ctx.db
      .select()
      .from(schema.user)
      .where(eq(schema.user.email, SUPERADMIN_EMAIL));
    expect(u?.twoFactorEnabled).toBe(true);
  });
});
