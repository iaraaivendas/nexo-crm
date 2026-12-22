import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { HttpError, NotFound } from "../../lib/errors.ts";
import { orgTx, requireOrg, requireRole } from "../../plugins/org-context.ts";
import { isConnected, isInstanceRefused, phoneOf } from "../../whatsapp/uazapi-connection.ts";

type ConnectionRow = typeof schema.whatsappConnections.$inferSelect;
type OrgRequest = Parameters<typeof orgTx>[0];

/** O que sai da API sobre uma conexão (nunca a apikey, o token nem o segredo do webhook). */
export function presentConnection(row: ConnectionRow, readOnly = false) {
  return {
    id: row.id,
    provider: row.provider,
    instanceName: row.instanceName,
    phone: row.phone,
    profileName: row.profileName,
    status: row.status,
    lastEventAt: row.lastEventAt,
    readOnly,
  };
}

/**
 * Conexões da organização em ordem de criação. As que passam do limite do plano (depois de um
 * rebaixamento) ficam só leitura: aparecem, mas não podem ser conectadas de novo.
 */
export function presentConnections(rows: ConnectionRow[], limit: number) {
  return [...rows]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((row, i) => presentConnection(row, i >= limit));
}

const idParams = z.object({ id: z.uuid() });

export const connectionRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);

  app.get("/api/org/connections", async (request) => {
    const rows = await orgTx(request, (tx) =>
      tx.select().from(schema.whatsappConnections).orderBy(schema.whatsappConnections.createdAt),
    );
    return presentConnections(rows, request.org.limits.whatsappConnections);
  });

  /** Token da instância, ou `null` se não houver ou não puder ser lido (chave trocada, dado corrompido). */
  function decryptToken(conn: ConnectionRow): string | null {
    if (!conn.credentialsEncrypted) return null;
    try {
      return app.cipher.decrypt(conn.credentialsEncrypted);
    } catch {
      return null;
    }
  }

  /** QR da Evolution, como sempre foi. */
  async function evolutionQr(request: OrgRequest, conn: ConnectionRow, mark: boolean) {
    const evo = app.evolution;
    if (!evo) throw new HttpError(503, { error: "evolution_not_configured" });
    const { base64 } = await evo.getQrCode(conn.instanceName);
    if (mark && conn.status !== "connected") {
      await orgTx(request, (tx) =>
        tx
          .update(schema.whatsappConnections)
          .set({ status: "connecting" })
          .where(eq(schema.whatsappConnections.id, conn.id)),
      );
    }
    const status = mark && conn.status !== "connected" ? "connecting" : conn.status;
    return { status, qrBase64: base64 || null };
  }

  /**
   * QR da Uazapi. Quem decide é o estado da instância: conectada fecha com `connected`; com QR
   * pendente devolve esse QR; sem QR pede para conectar e devolve o que ela gerou.
   */
  async function uazapiQr(request: OrgRequest, conn: ConnectionRow, mark: boolean) {
    const uazapi = app.uazapi;
    const token = decryptToken(conn);
    if (!uazapi || !token) throw new HttpError(503, { error: "uazapi_not_configured" });

    const setState = (patch: Partial<Pick<ConnectionRow, "status" | "phone">>) =>
      orgTx(request, (tx) =>
        tx
          .update(schema.whatsappConnections)
          .set(patch)
          .where(eq(schema.whatsappConnections.id, conn.id)),
      );

    try {
      let current = await uazapi.getStatus(token);
      if (!isConnected(current) && !current.qrcode) current = await uazapi.connect(token);
      if (isConnected(current)) {
        await setState({ status: "connected", phone: phoneOf(current) ?? conn.phone });
        return { status: "connected" as const, qrBase64: null };
      }
      if (mark) await setState({ status: "connecting" });
      return { status: "connecting" as const, qrBase64: current.qrcode };
    } catch (error) {
      // Token que a Uazapi não reconhece mais (instância apagada): a tela mostra o motivo.
      if (isInstanceRefused(error)) throw new HttpError(422, { error: "uazapi_invalid_instance" });
      throw error;
    }
  }

  async function qr(request: OrgRequest, markConnecting: boolean) {
    const parsed = idParams.safeParse(request.params);
    if (!parsed.success) throw NotFound();
    const [conn] = await orgTx(request, (tx) =>
      tx
        .select()
        .from(schema.whatsappConnections)
        .where(eq(schema.whatsappConnections.id, parsed.data.id)),
    );
    if (!conn) throw NotFound();
    if (markConnecting) {
      const all = await orgTx(request, (tx) => tx.select().from(schema.whatsappConnections));
      const view = presentConnections(all, request.org.limits.whatsappConnections);
      if (view.find((c) => c.id === conn.id)?.readOnly) {
        throw new HttpError(403, { error: "read_only" });
      }
    }
    return conn.provider === "uazapi"
      ? uazapiQr(request, conn, markConnecting)
      : evolutionQr(request, conn, markConnecting);
  }

  app.post("/api/org/connections/:id/connect", { preHandler: requireRole("admin") }, (request) =>
    qr(request, true),
  );
  app.get("/api/org/connections/:id/qr", { preHandler: requireRole("admin") }, (request) =>
    qr(request, false),
  );
};
