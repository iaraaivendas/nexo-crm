import * as schema from "@nexo/db";
import { type Plan, type PlanLimits, resolveLimits } from "@nexo/shared";
import { fromNodeHeaders } from "better-auth/node";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import type { Auth } from "../auth.ts";
import { logoUrl } from "../lib/logo.ts";

export type PlatformRole = "superadmin" | "user";
export type OrgRole = "admin" | "usuario";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: PlatformRole;
  /** App autenticador confirmado (obrigatório para o superadmin agir). */
  twoFactorEnabled: boolean;
}

export interface Session {
  id: string;
  userId: string;
  activeOrganizationId: string | null;
  impersonatedBy: string | null;
}

export interface OrgContext {
  id: string;
  name: string;
  slug: string;
  plan: Plan;
  limits: PlanLimits;
  timezone: string;
  logoUrl: string | null;
}

declare module "fastify" {
  interface FastifyInstance {
    auth: Auth;
    db: schema.Db;
  }
  interface FastifyRequest {
    user: SessionUser | null;
    session: Session | null;
  }
}

/** A sessão do superadmin vale no máximo 24 horas desde o login. */
export const SUPERADMIN_SESSION_MAX_MS = 24 * 60 * 60 * 1000;

async function loadSession(app: FastifyInstance, request: FastifyRequest) {
  const result = await app.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
  if (!result) return;
  const u = result.user as typeof result.user & {
    role?: string | null;
    twoFactorEnabled?: boolean | null;
  };
  const s = result.session as typeof result.session & {
    activeOrganizationId?: string | null;
    impersonatedBy?: string | null;
  };
  if (
    u.role === "superadmin" &&
    Date.now() - new Date(s.createdAt).getTime() > SUPERADMIN_SESSION_MAX_MS
  ) {
    // passou das 24 h: a sessão é revogada e o superadmin entra de novo (senha + código)
    await app.db.delete(schema.session).where(eq(schema.session.id, s.id));
    return;
  }
  request.user = {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role === "superadmin" ? "superadmin" : "user",
    twoFactorEnabled: u.twoFactorEnabled === true,
  };
  request.session = {
    id: s.id,
    userId: s.userId,
    activeOrganizationId: s.activeOrganizationId ?? null,
    impersonatedBy: s.impersonatedBy ?? null,
  };
}

export async function requireUser(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) return reply.code(401).send({ error: "unauthorized" });
}

/** Organização ativa da sessão e o papel do usuário nela (superadmin entra sem ser membro). */
export async function loadOrgContext(
  db: schema.Db,
  user: SessionUser,
  organizationId: string | null,
): Promise<{ org: OrgContext; role: OrgRole } | null> {
  if (!organizationId) return null;
  const [org] = await db
    .select()
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  if (!org) return null;
  const [membership] = await db
    .select({ role: schema.member.role })
    .from(schema.member)
    .where(
      and(
        eq(schema.member.organizationId, org.id),
        eq(schema.member.userId, user.id),
        eq(schema.member.active, true),
      ),
    )
    .limit(1);
  // Sem associação, só o superadmin com o segundo fator ligado entra.
  if (!membership && !(user.role === "superadmin" && user.twoFactorEnabled)) return null;
  const plan = org.plan as Plan;
  return {
    org: {
      id: org.id,
      name: org.name,
      slug: org.slug,
      plan,
      limits: resolveLimits(plan, org.limitOverrides as Partial<PlanLimits> | null),
      timezone: org.timezone,
      logoUrl: logoUrl(org.logo),
    },
    // Membro só é admin com o papel "admin"; papel desconhecido vale como usuário comum.
    // Sem associação, só o superadmin chega aqui, e ele age como admin.
    role: membership ? (membership.role === "admin" ? "admin" : "usuario") : "admin",
  };
}

/**
 * Rotas do Better Auth abertas ao navegador: só as que a tela usa. Organização, membros,
 * convites e admin passam pelas rotas do Nexo, que checam plano, papel e membro ativo.
 */
const PUBLIC_AUTH_ROUTES = new Set([
  "POST sign-in/email",
  "POST sign-up/email",
  "POST sign-out",
  "GET get-session",
  "POST request-password-reset",
  "POST reset-password",
  "POST organization/accept-invitation",
  // segundo fator: cadastrar o app e confirmar o código (no cadastro e no login).
  // Desligar (two-factor/disable) e trocar os códigos reserva ficam fechados.
  "POST two-factor/enable",
  "POST two-factor/verify-totp",
  "POST two-factor/verify-backup-code",
]);

/**
 * Corpo repassado ao Better Auth. No segundo fator, "trustDevice" sai: ele gravaria um cookie
 * que pula o código por 30 dias (renovado a cada login) — o código é pedido em todo login.
 */
function authBody(path: string, body: unknown): unknown {
  if (!path.startsWith("two-factor/") || !body || typeof body !== "object") return body;
  const { trustDevice: _ignored, ...rest } = body as Record<string, unknown>;
  return rest;
}

export function isPublicAuthRoute(method: string, path: string): boolean {
  // link do e-mail de redefinição: GET /api/auth/reset-password/<token>?callbackURL=...
  if (method === "GET" && /^reset-password\/[^/]+$/.test(path)) return true;
  return PUBLIC_AUTH_ROUTES.has(`${method} ${path}`);
}

export const authPlugin = fp<{ auth: Auth; db: schema.Db }>(async (app, opts) => {
  app.decorate("auth", opts.auth);
  app.decorate("db", opts.db);
  app.decorateRequest("user", null);
  app.decorateRequest("session", null);

  app.route({
    method: ["GET", "POST"],
    url: "/api/auth/*",
    async handler(request, reply) {
      const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
      const path = url.pathname.slice("/api/auth/".length).replace(/\/+$/, "");
      if (!isPublicAuthRoute(request.method, path)) {
        return reply.code(404).send({ error: "not_found" });
      }
      const req = new Request(url, {
        method: request.method,
        headers: fromNodeHeaders(request.headers),
        ...(request.body ? { body: JSON.stringify(authBody(path, request.body)) } : {}),
      });
      const response = await app.auth.handler(req);
      reply.status(response.status);
      for (const cookie of response.headers.getSetCookie()) reply.header("set-cookie", cookie);
      response.headers.forEach((value, key) => {
        if (key !== "set-cookie") reply.header(key, value);
      });
      return reply.send(response.body ? await response.text() : null);
    },
  });

  app.addHook("preHandler", async (request) => {
    if (request.url.startsWith("/api/auth/")) return;
    await loadSession(app, request);
  });
});
