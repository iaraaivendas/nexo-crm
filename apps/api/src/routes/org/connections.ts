import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { HttpError, NotFound } from "../../lib/errors.ts";
import { orgTx, requireOrg, requireRole } from "../../plugins/org-context.ts";

type ConnectionRow = typeof schema.whatsappConnections.$inferSelect;

/** O que sai da API sobre uma conexão (nunca a apikey). */
export function presentConnection(row: ConnectionRow, readOnly = false) {
  return {
    id: row.id,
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

  async function qr(request: Parameters<typeof orgTx>[0], markConnecting: boolean) {
    const parsed = idParams.safeParse(request.params);
    if (!parsed.success) throw NotFound();
    const evo = app.evolution;
    if (!evo) throw new HttpError(503, { error: "evolution_not_configured" });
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
    const { base64 } = await evo.getQrCode(conn.instanceName);
    if (markConnecting && conn.status !== "connected") {
      await orgTx(request, (tx) =>
        tx
          .update(schema.whatsappConnections)
          .set({ status: "connecting" })
          .where(eq(schema.whatsappConnections.id, conn.id)),
      );
    }
    const status = markConnecting && conn.status !== "connected" ? "connecting" : conn.status;
    return { status, qrBase64: base64 || null };
  }

  app.post("/api/org/connections/:id/connect", { preHandler: requireRole("admin") }, (request) =>
    qr(request, true),
  );
  app.get("/api/org/connections/:id/qr", { preHandler: requireRole("admin") }, (request) =>
    qr(request, false),
  );
};
