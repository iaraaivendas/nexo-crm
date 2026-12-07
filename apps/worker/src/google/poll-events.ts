import type { Cipher, Db } from "@nexo/db";
import * as schema from "@nexo/db";
import { type GoogleClient, GoogleError, type GoogleEvent, startOfLocalDate } from "@nexo/google";
import { and, eq, inArray, lt } from "drizzle-orm";

export interface GooglePollDeps {
  db: Db;
  google: GoogleClient | null;
  cipher: Cipher;
  now?: () => Date;
}

type LinkRow = typeof schema.googleCalendarLinks.$inferSelect;

const DAY = 86_400_000;
/** Primeira leitura (e depois de 410): eventos que terminam a partir de 7 dias atrás. */
const LOOKBACK_DAYS = 7;

/** Lê o Google de todos os vínculos (ou de um só) e atualiza os blocos da agenda. */
export async function pollGoogleEvents(deps: GooglePollDeps, linkId?: string): Promise<void> {
  if (!deps.google) return;
  const links = await schema.withSuperadmin(deps.db, (tx) =>
    tx
      .select()
      .from(schema.googleCalendarLinks)
      .where(linkId ? eq(schema.googleCalendarLinks.id, linkId) : undefined),
  );
  for (const link of links) {
    try {
      await pollLink(deps, deps.google, link);
    } catch (error) {
      if (!(error instanceof GoogleError)) throw error;
      if (error.reason === "invalid_grant") continue; // last_error já gravado na renovação
      await schema.withOrg(deps.db, link.organizationId, (tx) =>
        tx
          .update(schema.googleCalendarLinks)
          .set({ lastError: `Não foi possível ler o Google (${error.status})` })
          .where(eq(schema.googleCalendarLinks.id, link.id)),
      );
    }
  }
}

function eventTimes(e: GoogleEvent, timeZone: string): { start: Date; end: Date } | null {
  const at = (t: GoogleEvent["start"]) =>
    t?.dateTime ? new Date(t.dateTime) : t?.date ? startOfLocalDate(t.date, timeZone) : null;
  const start = at(e.start);
  const end = at(e.end);
  if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return { start, end };
}

async function pollLink(deps: GooglePollDeps, google: GoogleClient, link: LinkRow) {
  const now = deps.now?.() ?? new Date();
  const token = await schema.googleAccessToken(deps.db, link, { cipher: deps.cipher, google });
  let syncToken = link.syncToken;
  let restarted = !syncToken;
  let items: GoogleEvent[] = [];
  let nextSyncToken: string | null = null;
  let pageToken: string | undefined;
  for (;;) {
    let page: Awaited<ReturnType<GoogleClient["listEvents"]>>;
    try {
      page = await google.listEvents(token, link.calendarId, {
        syncToken,
        timeMin: new Date(now.getTime() - LOOKBACK_DAYS * DAY),
        pageToken,
      });
    } catch (error) {
      // Token de sincronização vencido: recomeça a leitura completa, uma vez.
      if (error instanceof GoogleError && error.status === 410 && syncToken) {
        syncToken = null;
        restarted = true;
        items = [];
        pageToken = undefined;
        continue;
      }
      throw error;
    }
    items.push(...page.items);
    if (!page.nextPageToken) {
      nextSyncToken = page.nextSyncToken;
      break;
    }
    pageToken = page.nextPageToken;
  }

  await schema.withOrg(deps.db, link.organizationId, async (tx) => {
    const cache = schema.googleEventsCache;
    const timeZone = await schema.orgTimezone(tx, link.organizationId);
    if (restarted) await tx.delete(cache).where(eq(cache.linkId, link.id));
    const ids = items.map((e) => e.id);
    const fromCrm = new Set(
      ids.length === 0
        ? []
        : (
            await tx
              .select({ id: schema.appointments.googleEventId })
              .from(schema.appointments)
              .where(inArray(schema.appointments.googleEventId, ids))
          ).map((r) => r.id),
    );
    for (const e of items) {
      const times = eventTimes(e, timeZone);
      const skip =
        e.status === "cancelled" ||
        e.transparency === "transparent" ||
        Boolean(e.extendedProperties?.private?.nexoAppointmentId) ||
        fromCrm.has(e.id) ||
        !times;
      if (skip || !times) {
        await tx.delete(cache).where(and(eq(cache.linkId, link.id), eq(cache.googleEventId, e.id)));
        continue;
      }
      const values = {
        startsAt: times.start,
        endsAt: times.end,
        title:
          e.visibility === "private" || e.visibility === "confidential"
            ? "Ocupado"
            : e.summary?.trim() || "Ocupado",
      };
      await tx
        .insert(cache)
        .values({
          ...values,
          organizationId: link.organizationId,
          linkId: link.id,
          userId: link.userId,
          googleEventId: e.id,
        })
        .onConflictDoUpdate({ target: [cache.linkId, cache.googleEventId], set: values });
    }
    // O que já passou da janela sai do cache.
    await tx
      .delete(cache)
      .where(
        and(
          eq(cache.linkId, link.id),
          lt(cache.endsAt, new Date(now.getTime() - LOOKBACK_DAYS * DAY)),
        ),
      );
    await tx
      .update(schema.googleCalendarLinks)
      .set({ syncToken: nextSyncToken, lastSyncAt: now, lastError: null })
      .where(eq(schema.googleCalendarLinks.id, link.id));
  });
}
