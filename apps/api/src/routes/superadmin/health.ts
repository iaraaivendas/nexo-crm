import * as schema from "@nexo/db";
import { and, asc, desc, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { audit } from "../../lib/audit.ts";
import { Conflict, NotFound } from "../../lib/errors.ts";
import { requireSuperadmin } from "../../plugins/superadmin.ts";
import { AGENT_REJECTED_EVENT } from "../v1/agent-leads.ts";

const params = z.object({ eventId: z.uuid() });

/** Evento sem erro e sem processar há mais que isso conta como parado (o worker os devolve à fila). */
const PENDING_AFTER_MIN = 5;

export const superadminHealthRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireSuperadmin);

  app.get("/api/superadmin/health", async () => {
    const org = schema.organization;
    const ev = schema.webhookEvents;
    const conn = schema.whatsappConnections;
    const link = schema.googleCalendarLinks;
    return schema.withSuperadmin(app.db, async (tx) => {
      const failed = await tx
        .select({
          id: ev.id,
          source: ev.source,
          organizationId: org.id,
          organizationName: org.name,
          event: ev.event,
          instance: ev.instance,
          agentName: schema.agents.name,
          receivedAt: ev.receivedAt,
          processedAt: ev.processedAt,
          error: ev.error,
        })
        .from(ev)
        .leftJoin(org, eq(org.id, ev.organizationId))
        .leftJoin(schema.agents, eq(schema.agents.id, ev.agentId))
        .where(isNotNull(ev.error))
        .orderBy(desc(ev.receivedAt))
        .limit(200);
      const [pending] = await tx
        .select({
          count: sql<number>`count(*)::int`,
          oldestReceivedAt: sql<Date | null>`min(${ev.receivedAt})`.mapWith(ev.receivedAt),
        })
        .from(ev)
        .where(
          and(
            isNull(ev.processedAt),
            isNull(ev.error),
            lt(ev.receivedAt, new Date(Date.now() - PENDING_AFTER_MIN * 60_000)),
          ),
        );
      const connections = await tx
        .select({
          organizationId: org.id,
          organizationName: org.name,
          instanceName: conn.instanceName,
          status: conn.status,
          lastEventAt: conn.lastEventAt,
        })
        .from(conn)
        .innerJoin(org, eq(org.id, conn.organizationId))
        // Caídas primeiro, depois conectando; dentro do grupo, há mais tempo sem evento primeiro.
        .orderBy(
          sql`case ${conn.status} when 'disconnected' then 0 when 'connecting' then 1 else 2 end`,
          asc(conn.lastEventAt),
        );
      const googleLinks = await tx
        .select({
          organizationId: org.id,
          organizationName: org.name,
          userName: schema.user.name,
          lastSyncAt: link.lastSyncAt,
          lastError: link.lastError,
        })
        .from(link)
        .innerJoin(org, eq(org.id, link.organizationId))
        .innerJoin(schema.user, eq(schema.user.id, link.userId))
        .orderBy(asc(org.name), asc(schema.user.name));
      return {
        events: failed.map((e) => ({
          id: e.id,
          source: e.source,
          organization: e.organizationId
            ? { id: e.organizationId, name: e.organizationName ?? "" }
            : null,
          event: e.event,
          origin: (e.source === "agent_api" ? e.agentName : e.instance) ?? "",
          receivedAt: e.receivedAt,
          processedAt: e.processedAt,
          error: e.error,
        })),
        pendingEvents: {
          olderThanMinutes: PENDING_AFTER_MIN,
          count: pending?.count ?? 0,
          oldestReceivedAt: pending?.oldestReceivedAt ?? null,
        },
        connections: connections.map((c) => ({
          organization: { id: c.organizationId, name: c.organizationName },
          instanceName: c.instanceName,
          status: c.status,
          lastEventAt: c.lastEventAt,
        })),
        googleLinks: googleLinks.map((g) => ({
          organization: { id: g.organizationId, name: g.organizationName },
          userName: g.userName,
          lastSyncAt: g.lastSyncAt,
          lastError: g.lastError,
        })),
      };
    });
  });

  app.post("/api/superadmin/health/reprocess/:eventId", async (request) => {
    const { eventId } = params.parse(request.params);
    const row = await schema.withSuperadmin(app.db, async (tx) => {
      const [found] = await tx
        .select({ event: schema.webhookEvents.event })
        .from(schema.webhookEvents)
        .where(eq(schema.webhookEvents.id, eventId));
      if (!found) throw NotFound();
      // Recusado na entrada (agente inativo, plano, corpo inválido): reprocessar pularia a checagem.
      if (found.event === AGENT_REJECTED_EVENT) throw Conflict("not_reprocessable");
      const [updated] = await tx
        .update(schema.webhookEvents)
        .set({ error: null, processedAt: null })
        .where(eq(schema.webhookEvents.id, eventId))
        .returning();
      return updated;
    });
    if (!row) throw NotFound();
    const queue = app.queues
      ? {
          evolution: app.queues.evolutionEvents,
          agent_api: app.queues.agentEvents,
          uazapi: app.queues.uazapiEvents,
        }[row.source]
      : undefined;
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
    return { id: row.id, processedAt: row.processedAt, error: row.error };
  });
};
