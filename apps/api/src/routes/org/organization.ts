import { randomUUID } from "node:crypto";
import multipart from "@fastify/multipart";
import * as schema from "@nexo/db";
import { PLAN_LABELS } from "@nexo/shared";
import { and, count, eq } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { audit } from "../../lib/audit.ts";
import { Invalid, NotFound } from "../../lib/errors.ts";
import { logoKey, logoUrl, MAX_LOGO_BYTES, sniffImage } from "../../lib/logo.ts";
import { requireOrg, requireRole } from "../../plugins/org-context.ts";

const patchBody = z
  .object({
    name: z.string().trim().min(2).max(120),
    timezone: z
      .string()
      .refine(
        (tz) => Intl.supportedValuesOf("timeZone").includes(tz) || tz === "UTC",
        "fuso inválido",
      ),
  })
  .partial();

async function present(db: schema.Db, request: FastifyRequest) {
  const [org] = await db
    .select()
    .from(schema.organization)
    .where(eq(schema.organization.id, request.org.id));
  if (!org) throw NotFound();
  const [users] = await db
    .select({ n: count() })
    .from(schema.member)
    .where(and(eq(schema.member.organizationId, org.id), eq(schema.member.active, true)));
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    logoUrl: logoUrl(org.logo),
    timezone: org.timezone,
    plan: request.org.plan,
    planLabel: PLAN_LABELS[request.org.plan],
    limits: request.org.limits,
    usage: { users: users?.n ?? 0 },
  };
}

export const organizationRoutes: FastifyPluginAsync = async (app) => {
  await app.register(multipart, {
    limits: { fileSize: MAX_LOGO_BYTES, files: 1, fields: 2 },
    throwFileSizeLimit: false,
  });
  app.addHook("preHandler", requireOrg);

  const setLogo = (organizationId: string, logo: string | null) =>
    app.db
      .update(schema.organization)
      .set({ logo })
      .where(eq(schema.organization.id, organizationId));

  app.get("/api/org/logo", async (request, reply) => {
    const [org] = await app.db
      .select({ logo: schema.organization.logo })
      .from(schema.organization)
      .where(eq(schema.organization.id, request.org.id));
    const file = org?.logo?.startsWith("org/") ? await app.storage.getObject(org.logo) : null;
    if (!file) throw NotFound();
    // SVG pode trazer script: a CSP com sandbox impede que rode se a URL for aberta direto.
    return reply
      .header("content-type", file.contentType)
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
      .header("cache-control", "private, max-age=86400")
      .send(Buffer.from(file.body));
  });

  app.post("/api/org/logo", { preHandler: requireRole("admin") }, async (request) => {
    const part = await request.file();
    if (!part) throw Invalid(["file"], "Escolha uma imagem.");
    const body = await part.toBuffer();
    if (part.file.truncated) throw Invalid(["file"], "A imagem pode ter até 1 MB.");
    const contentType = sniffImage(body);
    if (!contentType) throw Invalid(["file"], "Envie uma imagem PNG, JPG, SVG ou WebP.");
    const key = logoKey(request.org.id, randomUUID());
    await app.storage.putObject(key, body, contentType);
    await setLogo(request.org.id, key);
    if (request.user) {
      await audit(app.db, {
        actorUserId: request.user.id,
        action: "update_org_logo",
        organizationId: request.org.id,
      });
    }
    return { logoUrl: logoUrl(key) };
  });

  app.delete("/api/org/logo", { preHandler: requireRole("admin") }, async (request, reply) => {
    await setLogo(request.org.id, null);
    if (request.user) {
      await audit(app.db, {
        actorUserId: request.user.id,
        action: "remove_org_logo",
        organizationId: request.org.id,
      });
    }
    return reply.code(204).send();
  });

  app.get("/api/org", async (request) => present(app.db, request));

  app.patch("/api/org", { preHandler: requireRole("admin") }, async (request) => {
    // Plano e limites não entram aqui: só o superadmin muda (zod descarta campos extras).
    const body = patchBody.parse(request.body);
    await app.db
      .update(schema.organization)
      .set(body)
      .where(eq(schema.organization.id, request.org.id));
    if (body.timezone) request.org.timezone = body.timezone;
    if (request.user) {
      await audit(app.db, {
        actorUserId: request.user.id,
        action: "update_org_settings",
        organizationId: request.org.id,
        data: body,
      });
    }
    return present(app.db, request);
  });
};
