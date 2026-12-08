import { randomUUID } from "node:crypto";
import * as schema from "@nexo/db";
import { allows, requiredPlanFor } from "@nexo/shared";
import { and, asc, count, desc, eq, gt } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { audit } from "../../lib/audit.ts";
import { Conflict, NotFound, PlanLimitError } from "../../lib/errors.ts";
import { invitationMail } from "../../lib/mail-templates.ts";
import { lockPlanLimit } from "../../lib/plan-guard.ts";
import { requireOrg, requireRole } from "../../plugins/org-context.ts";

const inviteBody = z.object({
  email: z.email().transform((e) => e.trim().toLowerCase()),
  role: z.enum(["admin", "usuario"]),
});
const patchBody = z.object({
  active: z.boolean().optional(),
  role: z.enum(["admin", "usuario"]).optional(),
});
const idParams = z.object({ id: z.string().min(1) });

/** Membros ativos + convites pendentes válidos: é o que conta no limite de usuários. */
export async function countSeats(
  db: schema.Db | schema.Tx,
  organizationId: string,
): Promise<number> {
  const [members] = await db
    .select({ n: count() })
    .from(schema.member)
    .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.active, true)));
  const [pending] = await db
    .select({ n: count() })
    .from(schema.invitation)
    .where(
      and(
        eq(schema.invitation.organizationId, organizationId),
        eq(schema.invitation.status, "pending"),
        gt(schema.invitation.expiresAt, new Date()),
      ),
    );
  return (members?.n ?? 0) + (pending?.n ?? 0);
}

const memberColumns = {
  id: schema.member.id,
  userId: schema.user.id,
  name: schema.user.name,
  email: schema.user.email,
  role: schema.member.role,
  active: schema.member.active,
  createdAt: schema.member.createdAt,
};

/** Pessoas da organização no formato `Member` da interface: ativas primeiro, depois por nome. */
export function listMembers(db: schema.Db, organizationId: string, memberId?: string) {
  return db
    .select(memberColumns)
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(
      and(
        eq(schema.member.organizationId, organizationId),
        memberId ? eq(schema.member.id, memberId) : undefined,
      ),
    )
    .orderBy(desc(schema.member.active), asc(schema.user.name));
}

const invitationColumns = {
  id: schema.invitation.id,
  email: schema.invitation.email,
  role: schema.invitation.role,
  status: schema.invitation.status,
  expiresAt: schema.invitation.expiresAt,
  createdAt: schema.invitation.createdAt,
};

/** Prévia pública do convite (a tela de aceite, antes do login). O id do convite é o segredo do link. */
export const publicInvitationRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/invitations/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const [inv] = await app.db
      .select({
        id: schema.invitation.id,
        email: schema.invitation.email,
        organizationName: schema.organization.name,
        role: schema.invitation.role,
        status: schema.invitation.status,
        expiresAt: schema.invitation.expiresAt,
      })
      .from(schema.invitation)
      .innerJoin(schema.organization, eq(schema.organization.id, schema.invitation.organizationId))
      .where(eq(schema.invitation.id, id));
    if (!inv) throw NotFound();
    // Pendente mas vencido não pode mais ser aceito: a tela mostra como indisponível.
    const status =
      inv.status === "pending" && inv.expiresAt <= new Date() ? "canceled" : inv.status;
    return { ...inv, status };
  });
};

export const memberRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);
  const db = app.db;

  app.get("/api/org/members", async (request) => listMembers(db, request.org.id));

  app.get("/api/org/invitations", { preHandler: requireRole("admin") }, async (request) =>
    db
      .select(invitationColumns)
      .from(schema.invitation)
      .where(
        and(
          eq(schema.invitation.organizationId, request.org.id),
          eq(schema.invitation.status, "pending"),
          gt(schema.invitation.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(schema.invitation.createdAt)),
  );

  app.post("/api/org/invitations", { preHandler: requireRole("admin") }, async (request, reply) => {
    const body = inviteBody.parse(request.body);
    const org = request.org;
    const user = request.user;
    if (!user) throw NotFound();

    // Conferir e gravar sob a trava de pessoas da organização: convites simultâneos contariam
    // o mesmo total e passariam todos do limite do plano.
    const invitation = await db.transaction(async (tx) => {
      await lockPlanLimit(tx, org.id, "users");
      const [existingMember] = await tx
        .select({ id: schema.member.id })
        .from(schema.member)
        .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
        .where(and(eq(schema.member.organizationId, org.id), eq(schema.user.email, body.email)));
      if (existingMember) throw Conflict("already_member");
      const [existingInvite] = await tx
        .select({ id: schema.invitation.id })
        .from(schema.invitation)
        .where(
          and(
            eq(schema.invitation.organizationId, org.id),
            eq(schema.invitation.email, body.email),
            eq(schema.invitation.status, "pending"),
            gt(schema.invitation.expiresAt, new Date()),
          ),
        );
      if (existingInvite) throw Conflict("already_invited");

      const needed = (await countSeats(tx, org.id)) + 1;
      if (!allows(org.limits, "users", needed)) {
        throw new PlanLimitError("users", requiredPlanFor("users", needed));
      }

      const [created] = await tx
        .insert(schema.invitation)
        .values({
          id: randomUUID(),
          organizationId: org.id,
          email: body.email,
          role: body.role,
          status: "pending",
          expiresAt: new Date(Date.now() + 7 * 86_400_000),
          inviterId: user.id,
          createdAt: new Date(),
        })
        .returning(invitationColumns);
      if (!created) throw new Error("falha ao criar convite");
      return created;
    });
    await app.sendMail(
      invitationMail(body.email, org.name, `${app.config.baseUrl}/convite/${invitation.id}`),
    );
    await audit(db, {
      actorUserId: user.id,
      action: "invite_member",
      organizationId: org.id,
      data: { email: body.email, role: body.role },
    });
    return reply.code(201).send(invitation);
  });

  app.patch("/api/org/members/:id", { preHandler: requireRole("admin") }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = patchBody.parse(request.body);
    const user = request.user;
    if (!user) throw NotFound();
    const [target] = await db
      .select()
      .from(schema.member)
      .where(and(eq(schema.member.id, id), eq(schema.member.organizationId, request.org.id)));
    if (!target) throw NotFound();
    if (target.userId === user.id && (body.active === false || body.role === "usuario")) {
      throw Conflict("self");
    }
    await db.transaction(async (tx) => {
      // Reativar ocupa uma vaga: mesma trava dos convites, para não passar do plano junto com eles.
      if (body.active === true && !target.active) {
        await lockPlanLimit(tx, request.org.id, "users");
        const needed = (await countSeats(tx, request.org.id)) + 1;
        if (!allows(request.org.limits, "users", needed)) {
          throw new PlanLimitError("users", requiredPlanFor("users", needed));
        }
      }
      await tx
        .update(schema.member)
        .set({
          ...(body.active !== undefined && { active: body.active }),
          ...(body.role !== undefined && { role: body.role }),
        })
        .where(eq(schema.member.id, id));
    });
    if (body.active === false) {
      // Sessões abertas nessa organização perdem o acesso na próxima requisição.
      await db
        .update(schema.session)
        .set({ activeOrganizationId: null })
        .where(
          and(
            eq(schema.session.userId, target.userId),
            eq(schema.session.activeOrganizationId, request.org.id),
          ),
        );
    }
    await audit(db, {
      actorUserId: user.id,
      action: "update_member",
      organizationId: request.org.id,
      data: { memberId: id, ...body },
    });
    const [updated] = await listMembers(db, request.org.id, id);
    return updated;
  });

  app.delete(
    "/api/org/invitations/:id",
    { preHandler: requireRole("admin") },
    async (request, reply) => {
      const { id } = idParams.parse(request.params);
      const [inv] = await db
        .update(schema.invitation)
        .set({ status: "canceled" })
        .where(
          and(
            eq(schema.invitation.id, id),
            eq(schema.invitation.organizationId, request.org.id),
            eq(schema.invitation.status, "pending"),
          ),
        )
        .returning({ id: schema.invitation.id });
      if (!inv) throw NotFound();
      return reply.code(204).send();
    },
  );
};
