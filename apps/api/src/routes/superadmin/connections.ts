import * as schema from "@nexo/db";
import { WEBHOOK_EVENTS } from "@nexo/evolution";
import {
  allows,
  INSTANCE_NAME_PATTERN,
  type Plan,
  type PlanLimits,
  requiredPlanFor,
  resolveLimits,
} from "@nexo/shared";
import { UazapiError, type UazapiStatus, uazapiWebhookUrl } from "@nexo/uazapi";
import { count, eq } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { audit } from "../../lib/audit.ts";
import { Conflict, HttpError, NotFound, PlanLimitError } from "../../lib/errors.ts";
import { requireSuperadmin } from "../../plugins/superadmin.ts";
import { orgLimits } from "../../superadmin/present.ts";
import { isConnected, isInstanceRefused, phoneOf } from "../../whatsapp/uazapi-connection.ts";
import { newWebhookSecret } from "../../whatsapp/webhook-secret.ts";
import { presentConnection, presentConnections } from "../org/connections.ts";

const instanceName = z
  .string()
  .trim()
  .regex(INSTANCE_NAME_PATTERN, "Use de 2 a 64 letras, números, _ ou -");

/**
 * Corpo do POST: sem `provider` vale a Evolution, como sempre foi. Na Uazapi, `create` cria a
 * instância e `link` vincula uma que já existe, com o token dela.
 */
const body = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("evolution").optional(),
    instanceName,
    mode: z.enum(["link", "create"]),
  }),
  z.discriminatedUnion("mode", [
    z.object({ provider: z.literal("uazapi"), instanceName, mode: z.literal("create") }),
    z.object({
      provider: z.literal("uazapi"),
      instanceName,
      mode: z.literal("link"),
      token: z.string().trim().min(1).max(256),
    }),
  ]),
]);
type UazapiBody = Extract<z.infer<typeof body>, { provider: "uazapi" }>;
type EvolutionBody = Exclude<z.infer<typeof body>, { provider: "uazapi" }>;

const idParams = z.object({ id: z.string().min(1) });

/** Motivo de uma falha para o log, sem a mensagem nem o corpo (podem trazer token ou URL do aviso). */
function reasonOf(error: unknown): string {
  if (error instanceof UazapiError)
    return `Uazapi ${error.status}${error.code ? ` ${error.code}` : ""}`;
  return error instanceof Error ? error.name : "erro desconhecido";
}

export const superadminConnectionRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireSuperadmin);

  app.get("/api/superadmin/organizations/:id/connections", async (request) => {
    const { id } = idParams.parse(request.params);
    const rows = await schema.withSuperadmin(app.db, (tx) =>
      tx
        .select()
        .from(schema.whatsappConnections)
        .where(eq(schema.whatsappConnections.organizationId, id)),
    );
    const [org] = await app.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, id));
    if (!org) throw NotFound();
    return presentConnections(rows, orgLimits(org).whatsappConnections);
  });

  /**
   * Antes de gastar uma instância no provedor: a organização existe, o nome está livre (é único
   * entre todos os provedores) e a conexão cabe no limite do plano.
   */
  async function ensureRoom(orgId: string, name: string) {
    const [org] = await app.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));
    if (!org) throw NotFound();
    const limits = resolveLimits(
      org.plan as Plan,
      org.limitOverrides as Partial<PlanLimits> | null,
    );

    const existing = await schema.withSuperadmin(app.db, async (tx) => {
      const [taken] = await tx
        .select({ id: schema.whatsappConnections.id })
        .from(schema.whatsappConnections)
        .where(eq(schema.whatsappConnections.instanceName, name));
      const [n] = await tx
        .select({ n: count() })
        .from(schema.whatsappConnections)
        .where(eq(schema.whatsappConnections.organizationId, orgId));
      return { taken: Boolean(taken), count: n?.n ?? 0 };
    });
    if (existing.taken) throw Conflict("instance_taken");
    const needed = existing.count + 1;
    if (!allows(limits, "whatsappConnections", needed)) {
      throw new PlanLimitError(
        "whatsappConnections",
        requiredPlanFor("whatsappConnections", needed),
      );
    }
  }

  async function connectEvolution(orgId: string, { instanceName: name, mode }: EvolutionBody) {
    const evo = app.evolution;
    if (!evo) throw new HttpError(503, { error: "evolution_not_configured" });
    await ensureRoom(orgId, name);

    let apikey: string | null = null;
    let phone: string | null = null;
    let profileName: string | null = null;
    let status: schema.ConnectionStatus = "disconnected";
    if (mode === "link") {
      // Instância já existente (ex.: be-essence da Ana): só lê. NUNCA troca o webhook dela.
      const info = await evo.fetchInstance(name);
      ({ apikey, phone, profileName } = info);
      status = (await evo.getConnectionState(name)) === "open" ? "connected" : "disconnected";
    } else {
      const created = await evo.createInstance(name);
      apikey = created.apikey || null;
      const hookBase = app.config.evolution.publicWebhookUrl;
      const secret = app.config.evolution.webhookSecret;
      if (hookBase && secret) {
        await evo.setInstanceWebhook(name, {
          url: `${hookBase.replace(/\/+$/, "")}/webhooks/evolution/${secret}`,
          events: WEBHOOK_EVENTS,
        });
      }
    }

    const [row] = await schema.withOrg(app.db, orgId, (tx) =>
      tx
        .insert(schema.whatsappConnections)
        .values({
          organizationId: orgId,
          instanceName: name,
          phone,
          profileName,
          status,
          apikeyEncrypted: apikey ? app.cipher.encrypt(apikey) : null,
        })
        .returning(),
    );
    if (!row) throw new Error("falha ao gravar conexão");
    return { row, auditData: { instanceName: name } };
  }

  async function connectUazapi(request: FastifyRequest, orgId: string, input: UazapiBody) {
    const uazapi = app.uazapi;
    const base = app.config.publicWebhookBaseUrl;
    // Criar instância usa o token de administrador; vincular usa só o da própria instância.
    if (!uazapi || !base || (input.mode === "create" && !app.config.uazapi.adminToken)) {
      throw new HttpError(503, { error: "uazapi_not_configured" });
    }
    await ensureRoom(orgId, input.instanceName);

    let token: string;
    let live: UazapiStatus | null = null;
    if (input.mode === "create") {
      token = (await uazapi.createInstance(input.instanceName)).token;
    } else {
      token = input.token;
      try {
        live = await uazapi.getStatus(token);
      } catch (error) {
        if (isInstanceRefused(error))
          throw new HttpError(422, { error: "uazapi_invalid_instance" });
        throw error;
      }
    }

    /** Desfaz o que já foi feito: a linha e, só se foi criada agora, a instância (a vinculada é do cliente). */
    const undo = async (rowId: string | null) => {
      try {
        if (rowId) {
          await schema.withOrg(app.db, orgId, (tx) =>
            tx.delete(schema.whatsappConnections).where(eq(schema.whatsappConnections.id, rowId)),
          );
        }
      } finally {
        if (input.mode === "create") {
          await uazapi
            .deleteInstance(token)
            .catch((error) =>
              request.log.error(
                { instanceName: input.instanceName, reason: reasonOf(error) },
                "uazapi: instância criada não foi apagada, apague à mão",
              ),
            );
        }
      }
    };

    const secret = newWebhookSecret();
    let row: typeof schema.whatsappConnections.$inferSelect | undefined;
    try {
      [row] = await schema.withOrg(app.db, orgId, (tx) =>
        tx
          .insert(schema.whatsappConnections)
          .values({
            organizationId: orgId,
            instanceName: input.instanceName,
            provider: "uazapi",
            phone: live ? phoneOf(live) : null,
            profileName: live?.profileName ?? null,
            status: live && isConnected(live) ? "connected" : "disconnected",
            credentialsEncrypted: app.cipher.encrypt(token),
            webhookSecretEncrypted: app.cipher.encrypt(secret),
          })
          .returning(),
      );
      if (!row) throw new Error("falha ao gravar conexão");
    } catch (error) {
      await undo(null);
      throw error;
    }

    try {
      await uazapi.setWebhook(token, uazapiWebhookUrl(base, row.id, secret));
    } catch (error) {
      request.log.error(
        { instanceName: input.instanceName, reason: reasonOf(error) },
        "uazapi: não configurou o aviso da conexão",
      );
      await undo(row.id);
      throw new HttpError(502, { error: "uazapi_webhook_failed" });
    }
    return { row, auditData: { provider: "uazapi", instanceName: input.instanceName } };
  }

  app.post("/api/superadmin/organizations/:id/connections", async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const input = body.parse(request.body);
    const { row, auditData } =
      input.provider === "uazapi"
        ? await connectUazapi(request, id, input)
        : await connectEvolution(id, input);
    if (request.user) {
      await audit(app.db, {
        actorUserId: request.user.id,
        action: input.mode === "link" ? "link_connection" : "create_connection",
        organizationId: id,
        data: auditData,
      });
    }
    return reply.code(201).send(presentConnection(row));
  });
};
