import * as schema from "@nexo/db";
import type { RealtimeEvent } from "@nexo/shared";
import { and, asc, eq, gt, inArray, lt, type SQL, sql } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { hoursOn, insideHours } from "../../agenda/hours.ts";
import { presentAppointment, presentAppointments } from "../../agenda/present.ts";
import { Conflict, Invalid, NotFound } from "../../lib/errors.ts";
import { orgTx, requireOrg } from "../../plugins/org-context.ts";

const LIST_LIMIT = 2000;
const idParams = z.object({ id: z.string() });
const isUuid = (s: string) => z.uuid().safeParse(s).success;

const status = z.enum(schema.APPOINTMENT_STATUSES);
const fields = {
  contactId: z.string(),
  dealId: z.string().nullable().optional(),
  professionalId: z.string(),
  locationId: z.string(),
  startsAt: z.iso.datetime({ offset: true }),
  durationMin: z.number().int().min(5).max(720),
  subject: z.string().trim().min(1).max(200),
  notes: z.string().trim().max(2000).nullable().optional(),
  status,
  confirmOutsideHours: z.boolean().optional(),
};
const createBody = z.object({ ...fields, status: status.default("confirmado") });
const patchBody = z.object(fields).partial();
type Input = z.infer<typeof patchBody>;

const listQuery = z.object({
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  professionalId: z.string().optional(),
  locationId: z.string().optional(),
  status: z.string().optional(),
});

type AppointmentRow = typeof schema.appointments.$inferSelect;

async function isActiveMember(request: FastifyRequest, userId: string) {
  const [member] = await request.server.db
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(
      and(
        eq(schema.member.organizationId, request.org.id),
        eq(schema.member.userId, userId),
        eq(schema.member.active, true),
      ),
    );
  return Boolean(member);
}

/**
 * Valida e grava (cria ou altera), com a linha do tempo. Devolve o id e se o Google precisa
 * saber (profissional com Google, ou evento antigo a apagar).
 */
async function save(
  request: FastifyRequest,
  tx: schema.Tx,
  input: Input,
  existing?: AppointmentRow,
): Promise<{ id: string; sync: boolean }> {
  const contactId = input.contactId ?? existing?.contactId ?? "";
  const professionalId = input.professionalId ?? existing?.professionalId ?? "";
  const locationId = input.locationId ?? existing?.locationId ?? "";
  const startsAt = input.startsAt ? new Date(input.startsAt) : existing?.startsAt;
  const durationMin = input.durationMin ?? existing?.durationMin ?? 60;
  const subject = input.subject ?? existing?.subject ?? "";
  const notes = input.notes !== undefined ? input.notes || null : (existing?.notes ?? null);
  const nextStatus = input.status ?? existing?.status ?? "confirmado";
  if (!startsAt) throw Invalid(["startsAt"], "Data inválida");

  const [contact] = isUuid(contactId)
    ? await tx.select().from(schema.contacts).where(eq(schema.contacts.id, contactId))
    : [];
  if (!contact) throw Invalid(["contactId"], "Escolha o contato");
  if (
    professionalId !== existing?.professionalId &&
    !(await isActiveMember(request, professionalId))
  ) {
    throw Invalid(["professionalId"], "Escolha o profissional");
  }
  const [location] = isUuid(locationId)
    ? await tx.select().from(schema.locations).where(eq(schema.locations.id, locationId))
    : [];
  const locationChanged = locationId !== existing?.locationId;
  if (!location || (location.archivedAt && locationChanged)) {
    throw Invalid(["locationId"], "Escolha a unidade");
  }

  let dealId: string | null;
  if (input.dealId) {
    const [deal] = isUuid(input.dealId)
      ? await tx
          .select({ id: schema.deals.id })
          .from(schema.deals)
          .where(and(eq(schema.deals.id, input.dealId), eq(schema.deals.contactId, contact.id)))
      : [];
    if (!deal) throw Invalid(["dealId"], "Escolha um card deste contato");
    dealId = deal.id;
  } else if (input.dealId === null) {
    dealId = null;
  } else if (existing && contact.id === existing.contactId) {
    dealId = existing.dealId;
  } else {
    dealId = (await schema.latestDealsByContact(tx, [contact.id])).get(contact.id)?.id ?? null;
  }

  // Só confere o funcionamento quando o horário ou a unidade mudam de verdade.
  const timeChanged =
    !existing ||
    startsAt.getTime() !== existing.startsAt.getTime() ||
    durationMin !== existing.durationMin ||
    locationChanged;
  const tz = request.org.timezone;
  if (
    timeChanged &&
    nextStatus !== "cancelado" &&
    !input.confirmOutsideHours &&
    !insideHours(location.openingHours, startsAt, durationMin, tz)
  ) {
    throw Conflict("fora_do_horario", {
      openingHours: hoursOn(location.openingHours, startsAt, tz),
    });
  }

  const [googleLink] = await tx
    .select({ id: schema.googleCalendarLinks.id })
    .from(schema.googleCalendarLinks)
    .where(eq(schema.googleCalendarLinks.userId, professionalId));
  const sync = Boolean(googleLink || existing?.googleEventId);

  const values = {
    contactId: contact.id,
    dealId,
    professionalId,
    locationId: location.id,
    startsAt,
    durationMin,
    subject,
    notes,
    status: nextStatus,
    syncStatus: sync ? ("pendente" as const) : null,
    syncError: null,
  };
  const [row] = existing
    ? await tx
        .update(schema.appointments)
        .set(values)
        .where(eq(schema.appointments.id, existing.id))
        .returning()
    : await tx
        .insert(schema.appointments)
        .values({ ...values, organizationId: request.org.id, createdBy: request.user?.id ?? null })
        .returning();
  if (!row) throw new Error("falha ao gravar o agendamento");

  const action = !existing
    ? "criado"
    : nextStatus === "cancelado" && existing.status !== "cancelado"
      ? "cancelado"
      : "alterado";
  await tx.insert(schema.timelineEvents).values({
    organizationId: request.org.id,
    contactId: contact.id,
    dealId,
    type: "agendamento",
    author: `user:${request.user?.id ?? ""}`,
    data: {
      appointmentId: row.id,
      action,
      startsAt: row.startsAt.toISOString(),
      status: row.status,
      subject: row.subject,
      locationName: location.name,
    },
  });
  return { id: row.id, sync };
}

export const appointmentRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);

  const publish = (request: FastifyRequest, event: RealtimeEvent) =>
    app.realtime
      ?.publish(request.org.id, event)
      .catch((error) => request.log.warn({ error }, "falha ao publicar"));

  app.get("/api/org/appointments", async (request) => {
    const query = listQuery.parse(request.query);
    const a = schema.appointments;
    const where: (SQL | undefined)[] = [];
    // Entra o que ainda está acontecendo em `from` (termina depois dele).
    if (query.from) {
      where.push(
        sql`${a.startsAt} + ${a.durationMin} * interval '1 minute' > ${new Date(query.from)}`,
      );
    }
    if (query.to) where.push(lt(a.startsAt, new Date(query.to)));
    if (query.professionalId) where.push(eq(a.professionalId, query.professionalId));
    if (query.locationId) {
      if (!isUuid(query.locationId)) return { items: [], googleBlocks: [] };
      where.push(eq(a.locationId, query.locationId));
    }
    if (query.status) {
      const wanted = query.status.split(",").filter((s) => status.safeParse(s).success);
      where.push(inArray(a.status, wanted as schema.AppointmentStatus[]));
    }
    return orgTx(request, async (tx) => {
      const rows = await tx
        .select()
        .from(a)
        .where(and(...where))
        .orderBy(asc(a.startsAt), asc(a.id))
        .limit(LIST_LIMIT);
      const g = schema.googleEventsCache;
      const blocks = await tx
        .select()
        .from(g)
        .where(
          and(
            query.from ? gt(g.endsAt, new Date(query.from)) : undefined,
            query.to ? lt(g.startsAt, new Date(query.to)) : undefined,
            query.professionalId ? eq(g.userId, query.professionalId) : undefined,
          ),
        )
        .orderBy(asc(g.startsAt), asc(g.id))
        .limit(LIST_LIMIT);
      return {
        items: await presentAppointments(tx, rows),
        googleBlocks: blocks.map((b) => ({
          id: b.id,
          professionalId: b.userId,
          start: b.startsAt.toISOString(),
          end: b.endsAt.toISOString(),
          title: b.title,
        })),
      };
    });
  });

  /** Depois do commit: o worker leva o agendamento para o Google. */
  const enqueueSync = (request: FastifyRequest, appointmentId: string) =>
    app.queues?.googleSync
      .add("sync", { organizationId: request.org.id, appointmentId })
      .catch((error) => request.log.warn({ error }, "falha ao enfileirar o Google"));

  app.post("/api/org/appointments", async (request, reply) => {
    const body = createBody.parse(request.body);
    const { appointment, sync } = await orgTx(request, async (tx) => {
      const saved = await save(request, tx, body);
      return { appointment: await presentAppointment(tx, saved.id), sync: saved.sync };
    });
    if (!appointment) throw new Error("agendamento sumiu");
    if (sync) await enqueueSync(request, appointment.id);
    await publish(request, { type: "appointment.updated", appointmentId: appointment.id });
    return reply.code(201).send(appointment);
  });

  app.patch("/api/org/appointments/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    if (!isUuid(id)) throw NotFound();
    const body = patchBody.parse(request.body);
    const { appointment, sync } = await orgTx(request, async (tx) => {
      const [existing] = await tx
        .select()
        .from(schema.appointments)
        .where(eq(schema.appointments.id, id));
      if (!existing) throw NotFound();
      const saved = await save(request, tx, body, existing);
      return { appointment: await presentAppointment(tx, saved.id), sync: saved.sync };
    });
    if (!appointment) throw NotFound();
    if (sync) await enqueueSync(request, appointment.id);
    await publish(request, { type: "appointment.updated", appointmentId: appointment.id });
    return appointment;
  });
};
