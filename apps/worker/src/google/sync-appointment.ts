import type { Cipher, Db } from "@nexo/db";
import * as schema from "@nexo/db";
import { type GoogleClient, GoogleError, type GoogleEventInput, toZonedIso } from "@nexo/google";
import type { GoogleSyncJob, RealtimeEvent } from "@nexo/shared";
import { eq } from "drizzle-orm";

export interface GoogleSyncDeps {
  db: Db;
  google: GoogleClient | null;
  cipher: Cipher;
  publish: (organizationId: string, event: RealtimeEvent) => Promise<void>;
}

type LinkRow = typeof schema.googleCalendarLinks.$inferSelect;
type AppointmentRow = typeof schema.appointments.$inferSelect;

const MINUTE = 60_000;
const STATUS_LABEL: Record<schema.AppointmentStatus, string> = {
  pre_reservado: "Pré-reservado",
  confirmado: "Confirmado",
  realizado: "Realizado",
  nao_compareceu: "Não compareceu",
  cancelado: "Cancelado",
};

/** Evento já não existe no Google: apagar ou alterar é "nada a fazer". */
const gone = (error: unknown) =>
  error instanceof GoogleError && (error.status === 404 || error.status === 410);

/**
 * Id do evento no Google derivado do agendamento: o uuid sem hífens já é base32hex (0-9, a-f).
 * Se a criação estourar o tempo depois de o Google gravar, a nova tentativa recebe 409 em vez
 * de criar um segundo evento.
 */
export const googleEventIdFor = (appointmentId: string) =>
  appointmentId.replace(/-/g, "").toLowerCase();

/** Motivo curto para a tela ("erro com motivo"). */
export function syncErrorText(error: GoogleError): string {
  if (error.reason === "invalid_grant") return "Acesso ao Google revogado: conecte a conta de novo";
  if (error.status === 403) return "O Google recusou: sem permissão no calendário escolhido";
  if (error.status === 404) return "Calendário não encontrado no Google";
  if (error.status === 429) return "Limite de uso do Google atingido; tentando de novo";
  return `Google indisponível (${error.status}); tentando de novo`;
}

/** Falha que não é resposta do Google: tempo esgotado, rede, banco. */
function failureText(error: unknown): string {
  if (error instanceof GoogleError) return syncErrorText(error);
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError" || name === "AbortError") {
    return "O Google não respondeu a tempo; tentando de novo";
  }
  return "Falha ao sincronizar com o Google; tentando de novo";
}

/** Cria o evento com o id do agendamento; se já existe (tentativa anterior), altera. */
async function createEvent(
  google: GoogleClient,
  token: string,
  calendarId: string,
  body: GoogleEventInput,
  appointmentId: string,
): Promise<string> {
  const id = googleEventIdFor(appointmentId);
  try {
    return (await google.insertEvent(token, calendarId, { ...body, id })).id;
  } catch (error) {
    if (!(error instanceof GoogleError && error.status === 409)) throw error;
  }
  try {
    await google.patchEvent(token, calendarId, id, body);
    return id;
  } catch (error) {
    if (!gone(error)) throw error;
  }
  // O id ficou preso a um evento apagado que o Google não devolve mais: cria com id novo.
  return (await google.insertEvent(token, calendarId, body)).id;
}

function eventBody(
  a: AppointmentRow,
  contact: { name: string; phone: string | null },
  location: { name: string; address: string | null },
  timeZone: string,
): GoogleEventInput {
  const end = new Date(a.startsAt.getTime() + a.durationMin * MINUTE);
  return {
    summary: `${a.subject} · ${contact.name}`,
    description: [
      `Contato: ${contact.name}${contact.phone ? ` (${contact.phone})` : ""}`,
      `Unidade: ${location.name}`,
      `Estado: ${STATUS_LABEL[a.status]}`,
      a.notes ? `Observações: ${a.notes}` : null,
      "Criado pelo Nexo CRM",
    ]
      .filter(Boolean)
      .join("\n"),
    location: location.address || location.name,
    start: { dateTime: toZonedIso(a.startsAt, timeZone), timeZone },
    end: { dateTime: toZonedIso(end, timeZone), timeZone },
    status: a.status === "pre_reservado" ? "tentative" : "confirmed",
    extendedProperties: { private: { nexoAppointmentId: a.id } },
  };
}

/**
 * Leva o agendamento para o Google do profissional: cria, altera ou apaga o evento (cancelado,
 * troca de profissional ou de calendário). Qualquer falha (resposta do Google, tempo esgotado,
 * rede) grava `sync_status = erro` com o motivo e relança para a fila tentar de novo.
 */
export async function syncAppointment(deps: GoogleSyncDeps, job: GoogleSyncJob): Promise<void> {
  const { db, google, cipher } = deps;
  if (!google) return;
  const loaded = await schema.withOrg(db, job.organizationId, async (tx) => {
    const [a] = await tx
      .select()
      .from(schema.appointments)
      .where(eq(schema.appointments.id, job.appointmentId));
    if (!a) return null;
    const [contact] = await tx
      .select({ name: schema.contacts.name, phone: schema.contacts.phone })
      .from(schema.contacts)
      .where(eq(schema.contacts.id, a.contactId));
    const [location] = await tx
      .select({ name: schema.locations.name, address: schema.locations.address })
      .from(schema.locations)
      .where(eq(schema.locations.id, a.locationId));
    const links = await tx.select().from(schema.googleCalendarLinks);
    const timeZone = await schema.orgTimezone(tx, job.organizationId);
    return { a, contact, location, links, timeZone };
  });
  if (!loaded?.contact || !loaded.location) return;
  const { a, contact, location, links, timeZone } = loaded;
  const linkOf = (userId: string | null) => links.find((l) => l.userId === userId);
  const target = linkOf(a.professionalId);
  const wanted = target && a.status !== "cancelado" ? target : null;
  const tokenFor = (link: LinkRow) => schema.googleAccessToken(db, link, { cipher, google });

  let eventId = a.googleEventId;
  try {
    // Evento num lugar que não é mais o certo (cancelado, outro profissional ou calendário): apaga.
    if (
      eventId &&
      (!wanted || a.googleUserId !== wanted.userId || a.googleCalendarId !== wanted.calendarId)
    ) {
      const owner = linkOf(a.googleUserId);
      if (owner && a.googleCalendarId) {
        const calendarId = a.googleCalendarId;
        const id = eventId;
        await tokenFor(owner).then((token) =>
          google.deleteEvent(token, calendarId, id).catch((error) => {
            if (!gone(error)) throw error;
          }),
        );
      }
      eventId = null;
    }
    if (wanted) {
      const token = await tokenFor(wanted);
      const body = eventBody(a, contact, location, timeZone);
      if (eventId) {
        try {
          await google.patchEvent(token, wanted.calendarId, eventId, body);
        } catch (error) {
          if (!gone(error)) throw error;
          eventId = null;
        }
      }
      if (!eventId) eventId = await createEvent(google, token, wanted.calendarId, body, a.id);
    }
    await schema.withOrg(db, job.organizationId, (tx) =>
      tx
        .update(schema.appointments)
        .set({
          googleEventId: wanted ? eventId : null,
          googleCalendarId: wanted ? wanted.calendarId : null,
          googleUserId: wanted ? wanted.userId : null,
          syncStatus: target ? "ok" : null,
          syncError: null,
        })
        .where(eq(schema.appointments.id, a.id)),
    );
  } catch (error) {
    try {
      await schema.withOrg(db, job.organizationId, (tx) =>
        tx
          .update(schema.appointments)
          .set({ syncStatus: "erro", syncError: failureText(error) })
          .where(eq(schema.appointments.id, a.id)),
      );
      await deps.publish(job.organizationId, { type: "appointment.updated", appointmentId: a.id });
    } catch (markError) {
      console.error(`[worker] Google: não marcou o erro do agendamento ${a.id}`, markError);
    }
    throw error;
  }
  await deps.publish(job.organizationId, { type: "appointment.updated", appointmentId: a.id });
}
