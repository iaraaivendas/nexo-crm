import websocket from "@fastify/websocket";
import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";
import { loadOrgContext } from "../plugins/auth.ts";

/** GET /ws: autenticado pelo cookie; recebe os eventos da organização ativa. */
export const realtimeRoutes: FastifyPluginAsync = fp(async (app) => {
  await app.register(websocket);
  app.get("/ws", { websocket: true }, async (socket, request) => {
    const hub = app.realtime;
    const ctx = request.user
      ? await loadOrgContext(app.db, request.user, request.session?.activeOrganizationId ?? null)
      : null;
    if (!hub || !ctx) {
      socket.close(4401, "unauthorized");
      return;
    }
    const remove = hub.add(ctx.org.id, socket);
    socket.on("close", remove);
    socket.send(JSON.stringify({ type: "ready" }));
  });
});
