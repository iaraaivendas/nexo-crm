import { timingSafeEqual } from "node:crypto";
import * as schema from "@nexo/db";
import { and, eq } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

const payloadSchema = z
  .object({
    event: z.string().min(1),
    instance: z.string().min(1),
    data: z.unknown(),
    // A Evolution só manda a apikey da instância com AUTHENTICATION_EXPOSE_IN_FETCH_INSTANCES;
    // sem ela vem null. O segredo da URL é o que autentica; a apikey, quando vem, é conferida.
    apikey: z.string().nullish(),
  })
  .loose();

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const evolutionWebhookRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    "/webhooks/evolution/:secret",
    {
      // Mídia vem em base64 no próprio webhook (vídeo/documento de até ~45 MB vira ~60 MB):
      // um limite menor faria a Evolution receber 413 e a mensagem sumir da caixa.
      bodyLimit: 64 * 1024 * 1024,
      // O segredo é conferido antes de ler o corpo: pedido sem ele não gasta memória nem CPU
      // (sem isso, envios grandes sem login derrubavam a API).
      onRequest: async (request, reply) => {
        const expected = app.config.evolution.webhookSecret;
        const { secret } = request.params as { secret: string };
        if (!expected || !sameSecret(secret, expected)) {
          return reply.code(404).send({ error: "not_found" });
        }
      },
    },
    async (request) => {
      const parsed = payloadSchema.safeParse(request.body);
      if (!parsed.success) {
        request.log.warn(
          { issues: parsed.error.issues },
          "webhook evolution: payload inválido, descartado",
        );
        return { ok: true };
      }
      const payload = parsed.data;

      // Só conexão Evolution: a Uazapi não tem apikey (a conferência abaixo seria pulada) e outro
      // provedor com o mesmo nome de instância jogaria o aviso na organização errada.
      const [conn] = await schema.withSuperadmin(app.db, (tx) =>
        tx
          .select()
          .from(schema.whatsappConnections)
          .where(
            and(
              eq(schema.whatsappConnections.instanceName, payload.instance),
              eq(schema.whatsappConnections.provider, "evolution"),
            ),
          )
          .limit(1),
      );
      if (!conn) {
        request.log.info(
          { instance: payload.instance, event: payload.event },
          "webhook evolution: instância desconhecida",
        );
        return { ok: true };
      }
      if (payload.apikey && conn.apikeyEncrypted) {
        const known = app.cipher.decrypt(conn.apikeyEncrypted);
        if (!sameSecret(payload.apikey, known)) {
          request.log.warn(
            { instance: payload.instance },
            "webhook evolution: apikey não confere, descartado",
          );
          return { ok: true };
        }
      }

      const [row] = await schema.withOrg(app.db, conn.organizationId, (tx) =>
        tx
          .insert(schema.webhookEvents)
          .values({
            organizationId: conn.organizationId,
            source: "evolution",
            connectionId: conn.id,
            event: payload.event,
            instance: payload.instance,
            payload: request.body as object,
          })
          .returning({ id: schema.webhookEvents.id }),
      );
      if (row && app.queues) {
        await app.queues.evolutionEvents.add("event", { eventId: row.id }, { jobId: row.id });
      }
      return { ok: true };
    },
  );
};
