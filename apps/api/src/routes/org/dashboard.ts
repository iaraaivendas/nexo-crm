import * as schema from "@nexo/db";
import { asc, desc, eq, isNull } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import * as q from "../../dashboard/queries.ts";
import { Invalid } from "../../lib/errors.ts";
import { orgTx, requireOrg } from "../../plugins/org-context.ts";

const DAY = 86_400_000;
const MAX_DAYS = 366;
const isUuid = (s: string) => z.uuid().safeParse(s).success;

const dashboardQuery = z.object({
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  pipelineId: z.string().optional(),
  locationId: z.string().optional(),
});

const iso = (r: q.Range) => ({ from: r.from.toISOString(), to: r.to.toISOString() });

export const dashboardRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);

  /** Painel: período pedido (`to` exclusivo) contra o anterior de mesma duração. */
  app.get("/api/org/dashboard", async (request) => {
    const query = dashboardQuery.parse(request.query);
    const now = new Date();
    const to = query.to ? new Date(query.to) : now;
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 30 * DAY);
    if (from >= to) throw Invalid(["to"], "O fim do período vem depois do início");
    if (to.getTime() - from.getTime() > MAX_DAYS * DAY) {
      throw Invalid(["from"], "Escolha um período de até um ano");
    }
    const period = { from, to };
    const previous = { from: new Date(from.getTime() - (to.getTime() - from.getTime())), to: from };
    // Filtros que não apontam para nada (link antigo, id de outra organização) caem no padrão.
    const locationId = query.locationId && isUuid(query.locationId) ? query.locationId : null;
    const requestedPipeline =
      query.pipelineId && isUuid(query.pipelineId) ? query.pipelineId : null;
    const timeZone = request.org.timezone;

    return orgTx(request, async (tx) => {
      const p = schema.pipelines;
      const [requested] = requestedPipeline
        ? await tx.select({ id: p.id, name: p.name }).from(p).where(eq(p.id, requestedPipeline))
        : [];
      const [pipeline] = requested
        ? [requested]
        : await tx
            .select({ id: p.id, name: p.name })
            .from(p)
            .where(isNull(p.archivedAt))
            .orderBy(desc(p.isDefault), asc(p.createdAt), asc(p.id))
            .limit(1);
      const pipelineId = pipeline?.id ?? null;

      const contactsNow = await q.newContacts(tx, period);
      const contactsBefore = await q.newContacts(tx, previous);
      const open = await q.openConversations(tx);
      const awaiting = await q.awaitingHuman(tx);
      const firstNow = await q.firstResponseMedianSec(tx, period);
      const firstBefore = await q.firstResponseMedianSec(tx, previous);
      const handoffNow = await q.humanAfterHandoff(tx, period);
      const handoffBefore = await q.humanAfterHandoff(tx, previous);
      const apptNow = await q.appointmentCounts(tx, period, locationId);
      const apptBefore = await q.appointmentCounts(tx, previous, locationId);
      const wonNow = await q.wonDeals(tx, period, pipelineId);
      const wonBefore = await q.wonDeals(tx, previous, pipelineId);

      return {
        period: iso(period),
        previous: iso(previous),
        pipeline: pipeline ?? null,
        cards: {
          newContacts: q.metric(contactsNow, contactsBefore),
          openConversations: { ...q.metric(open.open, null), unassigned: open.unassigned },
          awaitingHuman: q.metric(awaiting.count, null),
          firstResponseMedianSec: q.metric(firstNow, firstBefore),
          humanAfterHandoffMedianSec: {
            ...q.metric(handoffNow.medianSec, handoffBefore.medianSec),
            handoffs: handoffNow.handoffs,
          },
          appointments: {
            ...q.metric(apptNow.total, apptBefore.total),
            confirmed: apptNow.confirmed,
          },
          attendanceRate: {
            ...q.metric(q.attendanceRate(apptNow), q.attendanceRate(apptBefore)),
            noShow: apptNow.no_show,
          },
          wonValue: { ...q.metric(wonNow.value, wonBefore.value), count: wonNow.count },
        },
        funnel: await q.funnel(tx, period, pipelineId),
        leadsPerDay: await q.leadsPerDay(tx, period, timeZone),
        messagesByAuthorWeekly: await q.messagesByAuthorWeekly(tx, period, timeZone),
        appointmentsByStatus: await q.appointmentsByStatus(tx, period, locationId),
        appointmentsByLocation: await q.appointmentsByLocation(tx, period),
        upcomingAppointments: await q.upcomingAppointments(tx, now, timeZone, locationId),
        awaitingHumanList: awaiting.list,
      };
    });
  });
};
