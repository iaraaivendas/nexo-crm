import * as schema from "@nexo/db";
import { type GoogleClient, GoogleError } from "@nexo/google";
import { and, eq, gte, ne, or } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { signState, verifyState } from "../../google/oauth.ts";
import { Conflict, HttpError, Invalid } from "../../lib/errors.ts";
import { orgTx, requireOrg } from "../../plugins/org-context.ts";

type LinkRow = typeof schema.googleCalendarLinks.$inferSelect;

const callbackQuery = z.object({
  code: z.string().optional(),
  state: z.string().optional(),
  error: z.string().optional(),
});
const patchBody = z.object({ calendarId: z.string().trim().min(1).max(300) });

/** `GoogleLink` do contrato. */
function presentLink(link: LinkRow | undefined) {
  if (!link) {
    return {
      connected: false,
      email: null,
      calendarId: null,
      calendarName: null,
      lastSyncAt: null,
      lastError: null,
    };
  }
  return {
    connected: true,
    email: link.email,
    calendarId: link.calendarId,
    calendarName: link.calendarName,
    lastSyncAt: link.lastSyncAt?.toISOString() ?? null,
    lastError: link.lastError,
  };
}

export const googleRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);
  const back = (result: "conectado" | "erro") =>
    `${app.config.baseUrl}/configuracoes/minha-conta?google=${result}`;
  const l = schema.googleCalendarLinks;

  function client(): GoogleClient {
    if (!app.google) throw Conflict("google_not_configured");
    return app.google;
  }

  const findLink = (request: FastifyRequest) =>
    orgTx(request, async (tx) => {
      const [link] = await tx
        .select()
        .from(l)
        .where(eq(l.userId, request.user?.id ?? ""));
      return link;
    });

  async function connectedLink(request: FastifyRequest) {
    const link = await findLink(request);
    if (!link) throw Conflict("google_not_connected");
    return link;
  }

  async function accessToken(link: LinkRow) {
    try {
      return await schema.googleAccessToken(app.db, link, { cipher: app.cipher, google: client() });
    } catch (error) {
      if (error instanceof GoogleError) throw new HttpError(502, { error: "google_error" });
      throw error;
    }
  }

  /** Depois de conectar ou trocar o calendário: lê o Google e leva a agenda futura para lá. */
  async function resync(request: FastifyRequest, linkId: string) {
    const a = schema.appointments;
    const ids = await orgTx(request, async (tx) => {
      const rows = await tx
        .update(a)
        .set({ syncStatus: "pendente", syncError: null })
        .where(
          and(
            eq(a.professionalId, request.user?.id ?? ""),
            gte(a.startsAt, new Date()),
            ne(a.status, "cancelado"),
          ),
        )
        .returning({ id: a.id });
      return rows.map((r) => r.id);
    });
    const queues = app.queues;
    if (!queues) return;
    await Promise.all([
      queues.googlePoll.add("poll", { linkId }),
      ...ids.map((appointmentId) =>
        queues.googleSync.add("sync", { organizationId: request.org.id, appointmentId }),
      ),
    ]).catch((error) => request.log.warn({ error }, "falha ao enfileirar o Google"));
  }

  app.get("/api/org/google", async (request) => presentLink(await findLink(request)));

  app.get("/api/org/google/connect", async (request) => {
    const state = signState(app.config.authSecret, {
      userId: request.user?.id ?? "",
      orgId: request.org.id,
    });
    return { url: client().authUrl(state) };
  });

  /** Volta do consentimento do Google (navegação do próprio navegador, com o cookie de sessão). */
  app.get("/api/org/google/callback", async (request, reply) => {
    const query = callbackQuery.parse(request.query);
    const target = query.state ? verifyState(app.config.authSecret, query.state) : null;
    if (!target || target.userId !== request.user?.id || target.orgId !== request.org.id) {
      request.log.warn("callback do Google com state inválido");
      return reply.redirect(back("erro"));
    }
    if (query.error || !query.code) return reply.redirect(back("erro"));
    const google = client();
    try {
      const tokens = await google.exchangeCode(query.code);
      const existing = await findLink(request);
      const refreshEncrypted = tokens.refreshToken
        ? app.cipher.encrypt(tokens.refreshToken)
        : existing?.refreshTokenEncrypted;
      if (!refreshEncrypted) return reply.redirect(back("erro"));
      const primary = await google.getCalendar(tokens.accessToken, "primary");
      const values = {
        email: primary.id,
        accessTokenEncrypted: app.cipher.encrypt(tokens.accessToken),
        refreshTokenEncrypted: refreshEncrypted,
        tokenExpiresAt: tokens.expiresAt,
        scope: tokens.scope,
        // O id real (o e-mail da conta), para a lista de calendários marcar o escolhido.
        calendarId: primary.id,
        calendarName: primary.summary,
        syncToken: null,
        connectedAt: new Date(),
        lastSyncAt: null,
        lastError: null,
      };
      const linkId = await orgTx(request, async (tx) => {
        // Reconectar (talvez com outra conta) recomeça do calendário principal.
        if (existing) {
          await tx
            .delete(schema.googleEventsCache)
            .where(eq(schema.googleEventsCache.linkId, existing.id));
          await tx.update(l).set(values).where(eq(l.id, existing.id));
          return existing.id;
        }
        const [created] = await tx
          .insert(l)
          .values({ ...values, organizationId: request.org.id, userId: request.user?.id ?? "" })
          .returning({ id: l.id });
        return created?.id ?? "";
      });
      await resync(request, linkId);
    } catch (error) {
      if (!(error instanceof GoogleError)) throw error;
      request.log.warn({ status: error.status, reason: error.reason }, "google recusou o vínculo");
      return reply.redirect(back("erro"));
    }
    return reply.redirect(back("conectado"));
  });

  app.get("/api/org/google/calendars", async (request) => {
    const link = await connectedLink(request);
    const token = await accessToken(link);
    try {
      return await client().listCalendars(token);
    } catch (error) {
      if (error instanceof GoogleError) throw new HttpError(502, { error: "google_error" });
      throw error;
    }
  });

  app.patch("/api/org/google", async (request) => {
    const body = patchBody.parse(request.body);
    const link = await connectedLink(request);
    const token = await accessToken(link);
    let calendar: Awaited<ReturnType<GoogleClient["getCalendar"]>>;
    try {
      calendar = await client().getCalendar(token, body.calendarId);
    } catch (error) {
      if (error instanceof GoogleError && error.status === 404) {
        throw Invalid(["calendarId"], "Calendário não encontrado nesta conta");
      }
      if (error instanceof GoogleError) throw new HttpError(502, { error: "google_error" });
      throw error;
    }
    const updated = await orgTx(request, async (tx) => {
      if (calendar.id !== link.calendarId) {
        await tx
          .delete(schema.googleEventsCache)
          .where(eq(schema.googleEventsCache.linkId, link.id));
      }
      const [row] = await tx
        .update(l)
        .set({ calendarId: calendar.id, calendarName: calendar.summary, syncToken: null })
        .where(eq(l.id, link.id))
        .returning();
      return row;
    });
    if (calendar.id !== link.calendarId) await resync(request, link.id);
    return presentLink(updated);
  });

  /** Desconecta: revoga no Google (melhor esforço) e apaga o vínculo e os blocos lidos. */
  app.delete("/api/org/google", async (request, reply) => {
    const link = await findLink(request);
    if (link) {
      if (app.google) {
        await app.google
          .revoke(app.cipher.decrypt(link.refreshTokenEncrypted))
          .catch((error) => request.log.warn({ error }, "falha ao revogar no Google"));
      }
      const a = schema.appointments;
      await orgTx(request, async (tx) => {
        // Sem a conta, não há mais como mexer nesses eventos: a agenda volta a "sem Google".
        await tx
          .update(a)
          .set({
            googleEventId: null,
            googleCalendarId: null,
            googleUserId: null,
            syncStatus: null,
            syncError: null,
          })
          .where(or(eq(a.professionalId, link.userId), eq(a.googleUserId, link.userId)));
        await tx.delete(l).where(eq(l.id, link.id));
      });
    }
    return reply.code(204).send();
  });
};
