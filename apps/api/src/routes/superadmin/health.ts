import * as schema from "@nexo/db";
import { desc, eq, isNotNull } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { audit } from "../../lib/audit.ts";
import { NotFound } from "../../lib/errors.ts";
import { requireSuperadmin } from "../../plugins/superadmin.ts";

const params = z.object({ eventId: z.uuid() });

export const superadminHealthRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireSuperadmin);

  app.get("/api/superadmin/health", async () => {
    const failed = await schema.withSuperadmin(app.db, (tx) =>
      tx
        .select({
          id: schema.webhookEvents.id,
          organizationId: schema.webhookEvents.organizationId,
          organizationName: schema.organization.name,
          source: schema.webhookEvents.source,
          event: schema.webhookEvents.event,
          instance: schema.webhookEvents.instance,
          receivedAt: schema.webhookEvents.receivedAt,
          attempts: schema.webhookEvents.attempts,
          error: schema.webhookEvents.error,
        })
        .from(schema.webhookEvents)
        .innerJoin(
          schema.organization,
          eq(schema.organization.id, schema.webhookEvents.organizationId),
        )
        .where(isNotNull(schema.webhookEvents.error))
        .orderBy(desc(schema.webhookEvents.receivedAt))
        .limit(200),
    );
    const connections = await schema.withSuperadmin(app.db, (tx) =>
      tx
        .select({
          id: schema.whatsappConnections.id,
          organizationId: schema.whatsappConnections.organizationId,
          organizationName: schema.organization.name,
          instanceName: schema.whatsappConnections.instanceName,
          status: schema.whatsappConnections.status,
          lastEventAt: schema.whatsappConnections.lastEventAt,
        })
        .from(schema.whatsappConnections)
        .innerJoin(
          schema.organization,
          eq(schema.organization.id, schema.whatsappConnections.organizationId),
        ),
    );
    return { failedEvents: failed, connections };
  });

  app.post("/api/superadmin/health/reprocess/:eventId", async (request) => {
    const { eventId } = params.parse(request.params);
    const [row] = await schema.withSuperadmin(app.db, (tx) =>
      tx
        .update(schema.webhookEvents)
        .set({ error: null, processedAt: null })
        .where(eq(schema.webhookEvents.id, eventId))
        .returning(),
    );
    if (!row) throw NotFound();
    const queue =
      row.source === "agent_api" ? app.queues?.agentEvents : app.queues?.evolutionEvents;
    // jobId novo: o id antigo pode estar retido como concluído/falho no BullMQ.
    await queue?.add("event", { eventId }, { jobId: `${eventId}-r${Date.now()}` });
    if (request.user) {
      await audit(app.db, {
        actorUserId: request.user.id,
        action: "reprocess_event",
        organizationId: row.organizationId,
        data: { eventId },
      });
    }
    return { ok: true };
  });
};
