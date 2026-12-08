import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  cookieFrom,
  createTestApp,
  PASSWORD,
  SUPERADMIN_EMAIL,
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

const ENABLE = "/api/auth/two-factor/enable";
const VERIFY_TOTP = "/api/auth/two-factor/verify-totp";
const VERIFY_BACKUP = "/api/auth/two-factor/verify-backup-code";
const ORGS = "/api/superadmin/organizations";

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
