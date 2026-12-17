import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { sameSecret } from "../../whatsapp/webhook-secret.ts";

const params = z.object({ connectionId: z.uuid(), secret: z.string().min(1) });

type Obj = Record<string, unknown>;

interface UazapiConnection {
  id: string;
  organizationId: string;
  instanceName: string;
  credentialsEncrypted: string | null;
}

/** Conexão achada no `onRequest`, para o handler não consultar de novo. */
const resolved = new WeakMap<FastifyRequest, UazapiConnection>();

/**
 * Cópia sem o `token` da instância, que a Uazapi manda na raiz de todo aviso. O original não é
 * alterado. (Cópia da usada no worker: a API não importa do worker.)
 */
function stripInstanceToken<T>(payload: T): T {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return payload;
  const { token: _token, ...rest } = payload as Obj;
  return rest as T;
}

export const uazapiWebhookRoutes: FastifyPluginAsync = async (app) => {
  /** Texto decifrado, ou `null` se o valor guardado não puder ser lido (chave trocada, dado corrompido). */
  const decryptOrNull = (value: string | null): string | null => {
    if (!value) return null;
    try {
      return app.cipher.decrypt(value);
    } catch {
      return null;
    }
  };

  app.post(
    "/webhooks/uazapi/:connectionId/:secret",
    {
      // Os avisos da Uazapi são JSON sem a mídia (o worker baixa o arquivo à parte): 5 MB sobra.
      bodyLimit: 5 * 1024 * 1024,
      // O segredo é conferido antes de ler o corpo: pedido sem ele não gasta memória nem CPU,
      // e chega 404 mesmo com JSON quebrado. Tudo que não bate responde o mesmo 404.
      onRequest: async (request, reply) => {
        const notFound = () => reply.code(404).send({ error: "not_found" });
        const parsed = params.safeParse(request.params);
        // connectionId fora do formato de UUID nem chega ao banco.
        if (!parsed.success) return notFound();
        const { connectionId, secret } = parsed.data;

        const [conn] = await schema.withSuperadmin(app.db, (tx) =>
          tx
            .select({
              id: schema.whatsappConnections.id,
              organizationId: schema.whatsappConnections.organizationId,
              instanceName: schema.whatsappConnections.instanceName,
              provider: schema.whatsappConnections.provider,
              credentialsEncrypted: schema.whatsappConnections.credentialsEncrypted,
              webhookSecretEncrypted: schema.whatsappConnections.webhookSecretEncrypted,
            })
            .from(schema.whatsappConnections)
            .where(eq(schema.whatsappConnections.id, connectionId))
            .limit(1),
        );
        if (conn?.provider !== "uazapi") return notFound();
        const expected = decryptOrNull(conn.webhookSecretEncrypted);
        if (!expected || !sameSecret(secret, expected)) return notFound();

        resolved.set(request, {
          id: conn.id,
          organizationId: conn.organizationId,
          instanceName: conn.instanceName,
          credentialsEncrypted: conn.credentialsEncrypted,
        });
      },
    },
    async (request) => {
      const conn = resolved.get(request);
      if (!conn) return { ok: true }; // inalcançável: o onRequest já respondeu 404
      const body = request.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: true };
      const payload = body as Obj;

      // Todo aviso da Uazapi traz o token da instância na raiz: ele confirma que o aviso é desta
      // conexão. O valor nunca vai para o log, para a resposta nem para o banco.
      const known = decryptOrNull(conn.credentialsEncrypted);
      if (typeof payload.token !== "string" || !known || !sameSecret(payload.token, known)) {
        request.log.warn(
          { connectionId: conn.id },
          "webhook uazapi: token da instância não confere, descartado",
        );
        return { ok: true };
      }

      const [row] = await schema.withOrg(app.db, conn.organizationId, (tx) =>
        tx
          .insert(schema.webhookEvents)
          .values({
            organizationId: conn.organizationId,
            source: "uazapi",
            connectionId: conn.id,
            event: String(payload.EventType ?? "desconhecido"),
            instance: conn.instanceName,
            payload: stripInstanceToken(payload),
          })
          .returning({ id: schema.webhookEvents.id }),
      );
      if (row && app.queues) {
        await app.queues.uazapiEvents.add("event", { eventId: row.id }, { jobId: row.id });
      }
      return { ok: true };
    },
  );
};
