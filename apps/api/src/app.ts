import type { Db } from "@nexo/db";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { type Auth, createAuth } from "./auth.ts";
import type { AppConfig } from "./config.ts";
import { registerErrorHandler } from "./lib/errors.ts";
import { createMailer, type SendMail } from "./lib/mail.ts";
import { authPlugin } from "./plugins/auth.ts";
import { healthRoutes } from "./routes/health.ts";
import { meRoutes } from "./routes/me.ts";
import { contactRoutes } from "./routes/org/contacts.ts";
import { memberRoutes } from "./routes/org/members.ts";
import { organizationRoutes } from "./routes/org/organization.ts";
import { superadminOrganizationRoutes } from "./routes/superadmin/organizations.ts";

declare module "fastify" {
  interface FastifyInstance {
    config: AppConfig;
    sendMail: SendMail;
  }
}

export interface AppDeps {
  db: Db;
  config: AppConfig;
  sendMail?: SendMail;
  auth?: Auth;
}

export async function buildApp(
  deps: AppDeps,
  opts: FastifyServerOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify(opts);
  registerErrorHandler(app);
  // Corpo vazio com content-type JSON (ex.: sign-out) não é erro.
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    const text = typeof body === "string" ? body : body.toString("utf8");
    if (!text) return done(null, undefined);
    try {
      done(null, JSON.parse(text));
    } catch (error) {
      (error as Error & { statusCode?: number }).statusCode = 400;
      done(error as Error, undefined);
    }
  });
  const sendMail =
    deps.sendMail ??
    createMailer({ apiKey: deps.config.resendApiKey, from: deps.config.mailFrom, log: app.log });
  const auth = deps.auth ?? createAuth({ db: deps.db, config: deps.config, sendMail });
  app.decorate("config", deps.config);
  app.decorate("sendMail", sendMail);
  await app.register(authPlugin, { auth, db: deps.db });
  await app.register(healthRoutes);
  await app.register(meRoutes);
  await app.register(contactRoutes);
  await app.register(memberRoutes);
  await app.register(organizationRoutes);
  await app.register(superadminOrganizationRoutes);
  return app;
}
