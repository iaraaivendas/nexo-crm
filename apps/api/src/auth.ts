import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { admin, organization, twoFactor } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import * as adminAccess from "better-auth/plugins/admin/access";
import * as orgAccess from "better-auth/plugins/organization/access";
import { and, desc, eq, gt } from "drizzle-orm";
import type { AppConfig } from "./config.ts";
import type { SendMail } from "./lib/mail.ts";
import { invitationMail } from "./lib/mail-templates.ts";

/** Papel global: superadmin = plataforma (Matheus); user = todo o resto. */
const platformAc = createAccessControl(adminAccess.defaultStatements);
const platformRoles = {
  superadmin: platformAc.newRole(adminAccess.adminAc.statements),
  user: platformAc.newRole(adminAccess.userAc.statements),
};

/** Papel na organização: admin = cliente contratante; usuario = time do cliente. */
const orgAc = createAccessControl(orgAccess.defaultStatements);
const orgRoles = {
  admin: orgAc.newRole(orgAccess.ownerAc.statements),
  usuario: orgAc.newRole(orgAccess.memberAc.statements),
};

/** Redes privadas e locais: só os proxies da frente (Traefik, Caddy) conectam a partir delas. */
const PRIVATE_PROXY_RANGES = [
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "127.0.0.0/8",
  "::1/128",
  "fc00::/7",
];

export interface AuthDeps {
  db: Db;
  config: AppConfig;
  sendMail: SendMail;
}

export function createAuth({ db, config, sendMail }: AuthDeps) {
  return betterAuth({
    appName: "Nexo CRM",
    baseURL: config.baseUrl,
    basePath: "/api/auth",
    secret: config.authSecret,
    trustedOrigins: config.trustedOrigins,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      // quem redefine a senha derruba as sessões abertas (inclusive de quem cadastrou antes)
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user, url }) {
        await sendMail({
          to: user.email,
          subject: "Redefinir sua senha do Nexo CRM",
          text: `Olá, ${user.name}.\n\nPara criar uma senha nova, abra: ${url}\n\nSe não foi você, ignore este e-mail.`,
        });
      },
    },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    advanced: {
      useSecureCookies: config.isProduction,
      // Em produção a requisição chega pelo Traefik e pelo Caddy, que somam os IPs da rede interna
      // ao X-Forwarded-For. Pulando esses saltos da direita para a esquerda, o limite de tentativas
      // do login conta por cliente, não num balde único de todo mundo.
      ipAddress: { trustedProxies: PRIVATE_PROXY_RANGES },
    },
    databaseHooks: {
      session: {
        create: {
          // Ao entrar, ativa a organização do membro (a mais recente).
          async before(session) {
            const [m] = await db
              .select({ organizationId: schema.member.organizationId })
              .from(schema.member)
              .where(and(eq(schema.member.userId, session.userId), eq(schema.member.active, true)))
              .orderBy(desc(schema.member.createdAt))
              .limit(1);
            return { data: { ...session, activeOrganizationId: m?.organizationId ?? null } };
          },
        },
      },
      user: {
        create: {
          // Sem cadastro público: só entra quem tem convite pendente ou é o superadmin.
          async before(user) {
            const email = user.email.toLowerCase();
            // o e-mail do superadmin só entra sem convite enquanto não existe superadmin (seed)
            if (config.superadminEmail && email === config.superadminEmail) {
              const [existing] = await db
                .select({ id: schema.user.id })
                .from(schema.user)
                .where(eq(schema.user.role, "superadmin"))
                .limit(1);
              if (!existing) return;
            }
            const [pending] = await db
              .select({ id: schema.invitation.id })
              .from(schema.invitation)
              .where(
                and(
                  eq(schema.invitation.email, email),
                  eq(schema.invitation.status, "pending"),
                  gt(schema.invitation.expiresAt, new Date()),
                ),
              )
              .limit(1);
            if (!pending) {
              throw new APIError("FORBIDDEN", {
                message: "Cadastro só por convite. Peça um convite ao responsável pela sua conta.",
              });
            }
          },
        },
      },
    },
    plugins: [
      // Segundo fator (app autenticador). Só o superadmin é obrigado; o desligamento
      // não é aberto ao navegador (ver PUBLIC_AUTH_ROUTES).
      twoFactor({ issuer: "Nexo CRM" }),
      admin({
        ac: platformAc,
        roles: platformRoles,
        adminRoles: ["superadmin"],
        defaultRole: "user",
      }),
      organization({
        ac: orgAc,
        roles: orgRoles,
        creatorRole: "admin",
        allowUserToCreateOrganization: false,
        disableOrganizationDeletion: true,
        invitationExpiresIn: 60 * 60 * 24 * 7,
        schema: {
          member: {
            additionalFields: {
              active: { type: "boolean", required: false, defaultValue: true, input: false },
            },
          },
          organization: {
            additionalFields: {
              // plano, limites e fuso só mudam pelas rotas do Nexo (superadmin / admin validado)
              timezone: {
                type: "string",
                required: true,
                defaultValue: "America/Sao_Paulo",
                input: false,
              },
              plan: { type: "string", required: true, defaultValue: "essencial", input: false },
              limitOverrides: { type: "json", required: false, input: false },
              settings: { type: "json", required: false, input: false },
            },
          },
        },
        async sendInvitationEmail(data) {
          await sendMail(
            invitationMail(
              data.email,
              data.organization.name,
              `${config.baseUrl}/convite/${data.id}`,
            ),
          );
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
