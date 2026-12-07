import { randomUUID } from "node:crypto";
import * as schema from "@nexo/db";
import { PLANS, type PlanLimits, resolveLimits } from "@nexo/shared";
import { count, eq } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { audit } from "../../lib/audit.ts";
import { Conflict, NotFound } from "../../lib/errors.ts";
import { invitationMail } from "../../lib/mail-templates.ts";
import { requireSuperadmin } from "../../plugins/superadmin.ts";

const planSchema = z.enum(PLANS as unknown as ["essencial", "profissional", "premium"]);
const limitOverridesSchema = z
  .object({
    pipelines: z.number().int().positive().nullable(),
    stagesPerPipeline: z.number().int().positive(),
    users: z.number().int().positive(),
    whatsappConnections: z.number().int().positive(),
    agentApi: z.boolean(),
    iaModule: z.boolean(),
  })
  .partial();

const createBody = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "use letras minúsculas, números e hífen"),
  timezone: z.string().default("America/Sao_Paulo"),
  plan: planSchema,
  adminEmail: z.email().transform((e) => e.toLowerCase()),
});

const patchBody = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  plan: planSchema.optional(),
  limitOverrides: limitOverridesSchema.nullable().optional(),
  timezone: z.string().optional(),
});

const idParams = z.object({ id: z.string().min(1) });

function present(org: typeof schema.organization.$inferSelect) {
  const plan = org.plan as (typeof PLANS)[number];
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    logo: org.logo,
    timezone: org.timezone,
    plan,
    limitOverrides: (org.limitOverrides as Partial<PlanLimits> | null) ?? null,
    limits: resolveLimits(plan, org.limitOverrides as Partial<PlanLimits> | null),
    createdAt: org.createdAt,
  };
}

export const superadminOrganizationRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireSuperadmin);
  const db = app.db;

  app.get("/api/superadmin/organizations", async () => {
    const orgs = await db.select().from(schema.organization).orderBy(schema.organization.name);
    const counts = await db
      .select({ organizationId: schema.member.organizationId, members: count() })
      .from(schema.member)
      .groupBy(schema.member.organizationId);
    const byOrg = new Map(counts.map((c) => [c.organizationId, c.members]));
    return {
      organizations: orgs.map((o) => ({
        ...present(o),
        members: byOrg.get(o.id) ?? 0,
        // Preenchidos nas fatias de conexão e saúde.
        connection: null,
        lastEventAt: null,
      })),
    };
  });

  app.get("/api/superadmin/organizations/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const [org] = await db.select().from(schema.organization).where(eq(schema.organization.id, id));
    if (!org) throw NotFound();
    const members = await db
      .select({
        id: schema.member.id,
        role: schema.member.role,
        userId: schema.user.id,
        name: schema.user.name,
        email: schema.user.email,
      })
      .from(schema.member)
      .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
      .where(eq(schema.member.organizationId, id));
    const invitations = await db
      .select()
      .from(schema.invitation)
      .where(eq(schema.invitation.organizationId, id));
    return { organization: present(org), members, invitations };
  });

  app.post("/api/superadmin/organizations", async (request, reply) => {
    const body = createBody.parse(request.body);
    const user = request.user;
    if (!user) throw NotFound();
    const [taken] = await db
      .select({ id: schema.organization.id })
      .from(schema.organization)
      .where(eq(schema.organization.slug, body.slug));
    if (taken) throw Conflict("slug_taken");

    const result = await db.transaction(async (tx) => {
      const [org] = await tx
        .insert(schema.organization)
        .values({
          id: randomUUID(),
          name: body.name,
          slug: body.slug,
          timezone: body.timezone,
          plan: body.plan,
          createdAt: new Date(),
        })
        .returning();
      if (!org) throw new Error("falha ao criar organização");
      const [invitation] = await tx
        .insert(schema.invitation)
        .values({
          id: randomUUID(),
          organizationId: org.id,
          email: body.adminEmail,
          role: "admin",
          status: "pending",
          expiresAt: new Date(Date.now() + 7 * 86_400_000),
          inviterId: user.id,
          createdAt: new Date(),
        })
        .returning();
      if (!invitation) throw new Error("falha ao criar convite");
      await audit(tx, {
        actorUserId: user.id,
        action: "create_org",
        organizationId: org.id,
        data: { plan: body.plan, adminEmail: body.adminEmail },
      });
      return { org, invitation };
    });

    await app.sendMail(
      invitationMail(
        body.adminEmail,
        result.org.name,
        `${app.config.baseUrl}/convite/${result.invitation.id}`,
      ),
    );
    return reply
      .code(201)
      .send({ organization: present(result.org), invitation: result.invitation });
  });

  app.patch("/api/superadmin/organizations/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const body = patchBody.parse(request.body);
    const user = request.user;
    if (!user) throw NotFound();
    const [org] = await db
      .update(schema.organization)
      .set({
        ...(body.name !== undefined && { name: body.name }),
        ...(body.plan !== undefined && { plan: body.plan }),
        ...(body.timezone !== undefined && { timezone: body.timezone }),
        ...(body.limitOverrides !== undefined && { limitOverrides: body.limitOverrides }),
      })
      .where(eq(schema.organization.id, id))
      .returning();
    if (!org) throw NotFound();
    await audit(db, { actorUserId: user.id, action: "update_org", organizationId: id, data: body });
    return present(org);
  });

  app.post("/api/superadmin/organizations/:id/enter", async (request) => {
    const { id } = idParams.parse(request.params);
    const user = request.user;
    const session = request.session;
    if (!user || !session) throw NotFound();
    const [org] = await db
      .select({ id: schema.organization.id })
      .from(schema.organization)
      .where(eq(schema.organization.id, id));
    if (!org) throw NotFound();
    await db
      .update(schema.session)
      .set({ activeOrganizationId: id })
      .where(eq(schema.session.id, session.id));
    await audit(db, { actorUserId: user.id, action: "enter_org", organizationId: id });
    return { ok: true, organizationId: id };
  });

  app.post("/api/superadmin/leave", async (request) => {
    const session = request.session;
    if (!session) throw NotFound();
    await db
      .update(schema.session)
      .set({ activeOrganizationId: null })
      .where(eq(schema.session.id, session.id));
    return { ok: true };
  });
};
