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
import { count, eq } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { audit } from "../../lib/audit.ts";
import { Conflict, HttpError, NotFound, PlanLimitError } from "../../lib/errors.ts";
import { requireSuperadmin } from "../../plugins/superadmin.ts";
import { orgLimits } from "../../superadmin/present.ts";
import { presentConnection, presentConnections } from "../org/connections.ts";

const body = z.object({
  instanceName: z
    .string()
    .trim()
    .regex(INSTANCE_NAME_PATTERN, "Use de 2 a 64 letras, números, _ ou -"),
  mode: z.enum(["link", "create"]),
});
const idParams = z.object({ id: z.string().min(1) });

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

  app.post("/api/superadmin/organizations/:id/connections", async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const { instanceName, mode } = body.parse(request.body);
    const evo = app.evolution;
    if (!evo) throw new HttpError(503, { error: "evolution_not_configured" });

    const [org] = await app.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, id));
    if (!org) throw NotFound();
    const limits = resolveLimits(
      org.plan as Plan,
      org.limitOverrides as Partial<PlanLimits> | null,
    );

    const existing = await schema.withSuperadmin(app.db, async (tx) => {
      const [taken] = await tx
        .select({ id: schema.whatsappConnections.id })
        .from(schema.whatsappConnections)
        .where(eq(schema.whatsappConnections.instanceName, instanceName));
      const [n] = await tx
        .select({ n: count() })
        .from(schema.whatsappConnections)
        .where(eq(schema.whatsappConnections.organizationId, id));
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

    let apikey: string | null = null;
    let phone: string | null = null;
    let profileName: string | null = null;
    let status: schema.ConnectionStatus = "disconnected";
    if (mode === "link") {
      // Instância já existente (ex.: be-essence da Ana): só lê. NUNCA troca o webhook dela.
      const info = await evo.fetchInstance(instanceName);
      ({ apikey, phone, profileName } = info);
      status =
        (await evo.getConnectionState(instanceName)) === "open" ? "connected" : "disconnected";
    } else {
      const created = await evo.createInstance(instanceName);
      apikey = created.apikey || null;
      const hookBase = app.config.evolution.publicWebhookUrl;
      const secret = app.config.evolution.webhookSecret;
      if (hookBase && secret) {
        await evo.setInstanceWebhook(instanceName, {
          url: `${hookBase.replace(/\/+$/, "")}/webhooks/evolution/${secret}`,
          events: WEBHOOK_EVENTS,
        });
      }
    }

    const [row] = await schema.withOrg(app.db, id, (tx) =>
      tx
        .insert(schema.whatsappConnections)
        .values({
          organizationId: id,
          instanceName,
          phone,
          profileName,
          status,
          apikeyEncrypted: apikey ? app.cipher.encrypt(apikey) : null,
        })
        .returning(),
    );
    if (!row) throw new Error("falha ao gravar conexão");
    if (request.user) {
      await audit(app.db, {
        actorUserId: request.user.id,
        action: mode === "link" ? "link_connection" : "create_connection",
        organizationId: id,
        data: { instanceName },
      });
    }
    return reply.code(201).send(presentConnection(row));
  });
};
