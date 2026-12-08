import type { LocalStorage } from "@nexo/storage";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

const query = z.object({ key: z.string().min(1), exp: z.string(), sig: z.string() });
const INLINE = /^(image|audio|video)\//;

/**
 * Mídia no disco local (sem R2): a URL assinada é a autorização, como no R2.
 * Só imagem/áudio/vídeo abrem no navegador; o resto vai como anexo, isolado.
 */
export const mediaRoutes: FastifyPluginAsync = async (app) => {
  if (app.storage.driver !== "local") return;
  const storage = app.storage as LocalStorage;

  app.get("/api/media", async (request, reply) => {
    const parsed = query.safeParse(request.query);
    const file = parsed.success
      ? await storage.read(parsed.data.key, parsed.data.exp, parsed.data.sig)
      : null;
    if (!file) return reply.code(404).send({ error: "not_found" });

    reply
      .header("content-type", file.contentType)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, max-age=900")
      .header(
        "content-security-policy",
        "default-src 'none'; media-src 'self'; img-src 'self'; frame-ancestors 'none'; sandbox",
      );
    if (!INLINE.test(file.contentType)) reply.header("content-disposition", "attachment");
    return reply.send(Buffer.from(file.body));
  });
};
