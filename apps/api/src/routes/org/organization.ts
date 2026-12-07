import * as schema from "@nexo/db";
import { PLAN_LABELS } from "@nexo/shared";
import { and, count, eq } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { audit } from "../../lib/audit.ts";
import { NotFound } from "../../lib/errors.ts";
import { requireOrg, requireRole } from "../../plugins/org-context.ts";

const patchBody = z
  .object({
    name: z.string().trim().min(2).max(120),
    logo: z.url().nullable(),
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
    logo: org.logo,
    timezone: org.timezone,
    plan: request.org.plan,
    planLabel: PLAN_LABELS[request.org.plan],
    limits: request.org.limits,
    usage: { users: users?.n ?? 0 },
  };
}

export const organizationRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);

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
