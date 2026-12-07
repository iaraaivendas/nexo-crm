import type { Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import { and, asc, desc, eq, gt, inArray } from "drizzle-orm";

type AppointmentRow = typeof schema.appointments.$inferSelect;
type LocationRow = typeof schema.locations.$inferSelect;

const MINUTE = 60_000;
/** Estados que ainda vão acontecer: entram no "próximo agendamento" do card. */
const UPCOMING: schema.AppointmentStatus[] = ["pre_reservado", "confirmado"];

export function presentLocation(l: LocationRow) {
  return { id: l.id, name: l.name, address: l.address, openingHours: l.openingHours };
}

/** `Appointment[]` do contrato; `sync` é null quando o profissional não tem Google. */
export async function presentAppointments(tx: Tx, rows: AppointmentRow[]) {
  if (rows.length === 0) return [];
  const ids = <K extends keyof AppointmentRow>(key: K) => [
    ...new Set(rows.map((r) => r[key] as string)),
  ];
  const [contacts, users, locations] = await Promise.all([
    tx
      .select({
        id: schema.contacts.id,
        name: schema.contacts.name,
        phone: schema.contacts.phone,
      })
      .from(schema.contacts)
      .where(inArray(schema.contacts.id, ids("contactId"))),
    tx
      .select({ id: schema.user.id, name: schema.user.name })
      .from(schema.user)
      .where(inArray(schema.user.id, ids("professionalId"))),
    tx
      .select({ id: schema.locations.id, name: schema.locations.name })
      .from(schema.locations)
      .where(inArray(schema.locations.id, ids("locationId"))),
  ]);
  const contactBy = new Map(contacts.map((c) => [c.id, c]));
  const userBy = new Map(users.map((u) => [u.id, u.name]));
  const locationBy = new Map(locations.map((l) => [l.id, l.name]));

  return rows.map((a) => {
    const contact = contactBy.get(a.contactId);
    return {
      id: a.id,
      contact: { id: a.contactId, name: contact?.name ?? "", phone: contact?.phone ?? "" },
      dealId: a.dealId,
      professional: { id: a.professionalId, name: userBy.get(a.professionalId) ?? "" },
      location: { id: a.locationId, name: locationBy.get(a.locationId) ?? "" },
      startsAt: a.startsAt.toISOString(),
      endsAt: new Date(a.startsAt.getTime() + a.durationMin * MINUTE).toISOString(),
      durationMin: a.durationMin,
      subject: a.subject,
      notes: a.notes,
      status: a.status,
      sync: a.syncStatus ? { status: a.syncStatus, error: a.syncError } : null,
    };
  });
}

export async function presentAppointment(tx: Tx, id: string) {
  const rows = await tx.select().from(schema.appointments).where(eq(schema.appointments.id, id));
  const [appointment] = await presentAppointments(tx, rows);
  return appointment;
}

/** Agenda do contato, mais recentes primeiro (ficha do contato). */
export async function appointmentsOfContact(tx: Tx, contactId: string) {
  const a = schema.appointments;
  const rows = await tx
    .select()
    .from(a)
    .where(eq(a.contactId, contactId))
    .orderBy(desc(a.startsAt), desc(a.id))
    .limit(100);
  return presentAppointments(tx, rows);
}

/** Próximo agendamento (pré-reservado ou confirmado, ainda por vir) de cada contato. */
export async function nextAppointmentsByContact(tx: Tx, contactIds: string[]) {
  if (contactIds.length === 0) return new Map<string, never>();
  const a = schema.appointments;
  const rows = await tx
    .selectDistinctOn([a.contactId], {
      contactId: a.contactId,
      id: a.id,
      startsAt: a.startsAt,
      status: a.status,
    })
    .from(a)
    .where(
      and(
        inArray(a.contactId, contactIds),
        gt(a.startsAt, new Date()),
        inArray(a.status, UPCOMING),
      ),
    )
    .orderBy(a.contactId, asc(a.startsAt), asc(a.id));
  return new Map(
    rows.map((r) => [
      r.contactId,
      { id: r.id, startsAt: r.startsAt.toISOString(), status: r.status },
    ]),
  );
}
