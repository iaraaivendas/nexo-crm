import { type Cipher, createCipher, type Db } from "@nexo/db";
import { createEvolutionClient, type EvolutionClient } from "@nexo/evolution";
import { createGoogleClient, type GoogleClient } from "@nexo/google";
import { createStorage, type Storage } from "@nexo/storage";
import { createUazapiClient, type UazapiClient } from "@nexo/uazapi";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { z } from "zod";
import { type Auth, createAuth } from "./auth.ts";
import type { AppConfig } from "./config.ts";
import { registerErrorHandler } from "./lib/errors.ts";
import { createMailer, type SendMail } from "./lib/mail.ts";
import { authPlugin } from "./plugins/auth.ts";
import type { Queues } from "./queues.ts";
import type { RealtimeHub } from "./realtime/hub.ts";
import { realtimeRoutes } from "./realtime/ws.ts";
import { healthRoutes } from "./routes/health.ts";
import { meRoutes } from "./routes/me.ts";
import { mediaRoutes } from "./routes/media.ts";
import { orgAgentRoutes } from "./routes/org/agents.ts";
import { appointmentRoutes } from "./routes/org/appointments.ts";
import { connectionRoutes } from "./routes/org/connections.ts";
import { contactRoutes } from "./routes/org/contacts.ts";
import { conversationRoutes } from "./routes/org/conversations.ts";
import { dashboardRoutes } from "./routes/org/dashboard.ts";
import { dealRoutes } from "./routes/org/deals.ts";
import { googleRoutes } from "./routes/org/google.ts";
import { locationRoutes } from "./routes/org/locations.ts";
import { memberRoutes, publicInvitationRoutes } from "./routes/org/members.ts";
import { organizationRoutes } from "./routes/org/organization.ts";
import { importRoutes } from "./routes/org/imports.ts";
import { pipelineRoutes } from "./routes/org/pipelines.ts";
import { superadminAgentRoutes } from "./routes/superadmin/agents.ts";
import { superadminConnectionRoutes } from "./routes/superadmin/connections.ts";
import { superadminHealthRoutes } from "./routes/superadmin/health.ts";
import { superadminOrganizationRoutes } from "./routes/superadmin/organizations.ts";
import { agentLeadRoutes } from "./routes/v1/agent-leads.ts";
import { evolutionWebhookRoutes } from "./routes/webhooks/evolution.ts";
import { uazapiWebhookRoutes } from "./routes/webhooks/uazapi.ts";

// Mensagens de validação (422) em português: a tela mostra a primeira.
z.config(z.locales.pt());

declare module "fastify" {
  interface FastifyInstance {
    config: AppConfig;
    sendMail: SendMail;
    cipher: Cipher;
    /** null quando EVOLUTION_BASE_URL/EVOLUTION_GLOBAL_APIKEY não estão definidos. */
    evolution: EvolutionClient | null;
    /** null quando UAZAPI_BASE_URL não está definida. */
    uazapi: UazapiClient | null;
    /** null sem REDIS_URL (eventos ficam gravados, sem fila). */
    queues: Queues | null;
    realtime: RealtimeHub | null;
    /** Mídia: R2 ou disco local com URL assinada. */
    storage: Storage;
    /** null sem GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET. */
    google: GoogleClient | null;
  }
}

export interface AppDeps {
  db: Db;
  config: AppConfig;
  sendMail?: SendMail;
  auth?: Auth;
  evolution?: EvolutionClient | null;
  uazapi?: UazapiClient | null;
  queues?: Queues | null;
  realtime?: RealtimeHub | null;
  storage?: Storage;
  google?: GoogleClient | null;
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
  app.decorate("cipher", createCipher(deps.config.encryptionKey));
  const evo = deps.config.evolution;
  app.decorate(
    "evolution",
    deps.evolution !== undefined
      ? deps.evolution
      : evo.baseUrl && evo.globalApiKey
        ? createEvolutionClient({ baseUrl: evo.baseUrl, apiKey: evo.globalApiKey })
        : null,
  );
  const uaz = deps.config.uazapi;
  app.decorate(
    "uazapi",
    deps.uazapi !== undefined
      ? deps.uazapi
      : uaz.baseUrl
        ? createUazapiClient({ baseUrl: uaz.baseUrl, adminToken: uaz.adminToken })
        : null,
  );
  app.decorate("queues", deps.queues ?? null);
  app.decorate(
    "google",
    deps.google !== undefined
      ? deps.google
      : deps.config.google
        ? createGoogleClient(deps.config.google)
        : null,
  );
  app.decorate("realtime", deps.realtime ?? null);
  app.decorate(
    "storage",
    deps.storage ??
      createStorage(deps.config.storage, {
        encryptionKey: deps.config.encryptionKey,
        publicBaseUrl: deps.config.baseUrl,
      }),
  );
  await app.register(authPlugin, { auth, db: deps.db });
  await app.register(healthRoutes);
  await app.register(meRoutes);
  await app.register(contactRoutes);
  await app.register(memberRoutes);
  await app.register(publicInvitationRoutes);
  await app.register(organizationRoutes);
  await app.register(superadminOrganizationRoutes);
  await app.register(superadminConnectionRoutes);
  await app.register(connectionRoutes);
  await app.register(evolutionWebhookRoutes);
  await app.register(uazapiWebhookRoutes);
  await app.register(superadminHealthRoutes);
  await app.register(realtimeRoutes);
  await app.register(mediaRoutes);
  await app.register(conversationRoutes);
  await app.register(pipelineRoutes);
  await app.register(importRoutes);
  await app.register(dealRoutes);
  await app.register(locationRoutes);
  await app.register(appointmentRoutes);
  await app.register(googleRoutes);
  await app.register(dashboardRoutes);
  await app.register(orgAgentRoutes);
  await app.register(superadminAgentRoutes);
  await app.register(agentLeadRoutes);
  return app;
}
