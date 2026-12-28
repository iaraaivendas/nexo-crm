import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as schema from "@nexo/db";
import { createDb, type Db } from "@nexo/db";
import { TEST_DATABASE_URL, truncateAll } from "@nexo/db/test";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { type AppDeps, buildApp } from "../src/app.ts";
import type { AppConfig } from "../src/config.ts";
import type { Mail } from "../src/lib/mail.ts";
import { createQueues, type Queues } from "../src/queues.ts";
import { createRealtimeHub, type RealtimeHub } from "../src/realtime/hub.ts";

export const SUPERADMIN_EMAIL = "superadmin@exemplo.com";
export const PASSWORD = "senha-de-teste-123";

export const TEST_REDIS_URL = process.env.REDIS_URL_TEST ?? "redis://localhost:6379/1";

export const testConfig: AppConfig = {
  databaseUrl: TEST_DATABASE_URL,
  redisUrl: TEST_REDIS_URL,
  baseUrl: "http://localhost:5173",
  authSecret: "segredo-de-teste-com-mais-de-32-caracteres!!",
  superadminEmail: SUPERADMIN_EMAIL,
  resendApiKey: null,
  mailFrom: "teste@exemplo.com",
  trustedOrigins: ["http://localhost:5173"],
  isProduction: false,
  encryptionKey: Buffer.alloc(32, 7).toString("base64"),
  evolution: {
    baseUrl: null,
    globalApiKey: null,
    webhookSecret: "segredo-do-webhook-de-teste",
    publicWebhookUrl: null,
  },
  uazapi: { baseUrl: null, adminToken: null },
  publicWebhookBaseUrl: null,
  whatsappTestAllowlist: [],
  storage: { r2: null, localDir: mkdtempSync(join(tmpdir(), "nexo-api-storage-")) },
  google: null,
};

export interface TestContext {
  queues: Queues | null;
  realtime: RealtimeHub | null;
  app: FastifyInstance;
  db: Db;
  mails: Mail[];
  close: () => Promise<void>;
}

export async function createTestApp(
  overrides: Partial<AppDeps> & { withQueues?: boolean; withRealtime?: boolean } = {},
): Promise<TestContext> {
  const { withQueues, withRealtime, ...deps } = overrides;
  const queues = withQueues ? createQueues(TEST_REDIS_URL, "nexo-test") : null;
  const realtime = withRealtime ? createRealtimeHub(TEST_REDIS_URL) : null;
  await realtime?.ready;
  const db = createDb(TEST_DATABASE_URL, { max: 5 });
  await truncateAll(db);
  const mails: Mail[] = [];
  const app = await buildApp({
    db,
    config: testConfig,
    sendMail: async (mail) => {
      mails.push(mail);
    },
    evolution: null,
    uazapi: null,
    queues,
    realtime,
    ...deps,
  });
  return {
    queues,
    realtime,
    app,
    db,
    mails,
    close: async () => {
      await app.close();
      await queues?.close();
      await realtime?.close();
      await db.$client.end();
    },
  };
}

export async function seedOrganization(
  db: Db,
  values: Partial<typeof schema.organization.$inferInsert> = {},
) {
  const id = values.id ?? randomUUID();
  const [org] = await db
    .insert(schema.organization)
    .values({
      id,
      name: "Clínica Teste",
      slug: `org-${id.slice(0, 8)}`,
      createdAt: new Date(),
      ...values,
    })
    .returning();
  if (!org) throw new Error("falha ao criar organização");
  return org;
}

export async function seedInvitation(
  db: Db,
  organizationId: string,
  email: string,
  role: "admin" | "usuario" = "usuario",
  inviterId?: string,
) {
  let inviter = inviterId;
  if (!inviter) {
    inviter = randomUUID();
    await db.insert(schema.user).values({
      id: inviter,
      name: "Quem convidou",
      email: `convidou-${inviter.slice(0, 8)}@exemplo.com`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }
  const [inv] = await db
    .insert(schema.invitation)
    .values({
      id: randomUUID(),
      organizationId,
      email,
      role,
      status: "pending",
      expiresAt: new Date(Date.now() + 86_400_000),
      inviterId: inviter,
      createdAt: new Date(),
    })
    .returning();
  if (!inv) throw new Error("falha ao criar convite");
  return inv;
}

export function cookieFrom(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  return list.map((c) => String(c).split(";")[0]).join("; ");
}

export async function signUp(app: FastifyInstance, email: string, name = "Pessoa Teste") {
  return app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    headers: { origin: testConfig.baseUrl },
    payload: { email, password: PASSWORD, name },
  });
}

export async function signIn(app: FastifyInstance, email: string): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/api/auth/sign-in/email",
    headers: { origin: testConfig.baseUrl },
    payload: { email, password: PASSWORD },
  });
  if (res.statusCode !== 200) throw new Error(`sign-in falhou: ${res.statusCode} ${res.body}`);
  return cookieFrom(res);
}

/** Cria usuário já membro da organização e devolve o cookie de sessão. */
export async function memberSession(
  ctx: TestContext,
  organizationId: string,
  email: string,
  role: "admin" | "usuario" = "admin",
): Promise<{ cookie: string; userId: string }> {
  const inv = await seedInvitation(ctx.db, organizationId, email, role);
  const up = await signUp(ctx.app, email);
  if (up.statusCode !== 200) throw new Error(`sign-up falhou: ${up.body}`);
  const [u] = await ctx.db.select().from(schema.user).where(eq(schema.user.email, email));
  if (!u) throw new Error("usuário não criado");
  await ctx.db.insert(schema.member).values({
    id: randomUUID(),
    organizationId,
    userId: u.id,
    role,
    createdAt: new Date(),
  });
  await ctx.db
    .update(schema.invitation)
    .set({ status: "accepted" })
    .where(eq(schema.invitation.id, inv.id));
  return { cookie: await signIn(ctx.app, email), userId: u.id };
}

/** Superadmin com sessão (cria pelo seed e define a senha de teste). */
export async function superadminSession(ctx: TestContext): Promise<string> {
  await signUp(ctx.app, SUPERADMIN_EMAIL, "Matheus");
  await ctx.db
    .update(schema.user)
    .set({ role: "superadmin" })
    .where(eq(schema.user.email, SUPERADMIN_EMAIL));
  const cookie = await signIn(ctx.app, SUPERADMIN_EMAIL);
  // Liga o segundo fator depois do login: a sessão já existe e o superadmin passa nas rotas.
  // O fluxo real do app autenticador é coberto em superadmin-2fa.test.ts.
  await ctx.db
    .update(schema.user)
    .set({ twoFactorEnabled: true })
    .where(eq(schema.user.email, SUPERADMIN_EMAIL));
  return cookie;
}
