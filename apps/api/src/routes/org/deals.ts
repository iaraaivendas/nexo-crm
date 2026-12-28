import * as schema from "@nexo/db";
import type { RealtimeEvent } from "@nexo/shared";
import {
  and,
  arrayContains,
  desc,
  eq,
  gte,
  ilike,
  isNull,
  lt,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { likeEscape } from "../../contacts/list.ts";
import { assertCanEditDeal } from "../../deals/permissions.ts";
import { presentDeal, presentDeals } from "../../deals/present.ts";
import { Forbidden, HttpError, Invalid, NotFound } from "../../lib/errors.ts";
import { orgTx, requireOrg } from "../../plugins/org-context.ts";
import { writablePipeline } from "./pipelines.ts";

const LIST_LIMIT = 2000;
const idParams = z.object({ id: z.string() });
const isUuid = (s: string) => z.uuid().safeParse(s).success;

const fieldValue = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);
const tags = z.array(z.string().trim().min(1).max(50)).max(50);
const createBody = z.object({
  pipelineId: z.string(),
  stageId: z.uuid().optional(),
  contactId: z.string(),
  title: z.string().trim().max(200).optional(),
  value: z.number().nonnegative().nullable().optional(),
  assignedTo: z.string().min(1).nullable().optional(),
  tags: tags.optional(),
});
const patchBody = z.object({
  stageId: z.uuid().optional(),
  pipelineId: z.string().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  value: z.number().nonnegative().nullable().optional(),
  assignedTo: z.string().min(1).nullable().optional(),
  tags: tags.optional(),
  fields: z.record(z.string().max(60), fieldValue).optional(),
});
const listQuery = z.object({
  pipelineId: z.uuid().optional(),
  assignedTo: z.string().optional(),
  tag: z.string().optional(),
  stageId: z.uuid().optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  q: z.string().trim().max(100).optional(),
});

async function assertAssignee(request: FastifyRequest, userId: string | null | undefined) {
  if (!userId) return;
  const [member] = await request.server.db
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(
      and(
        eq(schema.member.organizationId, request.org.id),
        eq(schema.member.userId, userId),
        eq(schema.member.active, true),
      ),
    );
  if (!member) throw new HttpError(422, { error: "invalid_assignee" });
}

async function stageOf(tx: schema.Tx, pipelineId: string, stageId: string | undefined) {
  if (!stageId) {
    const initial = await schema.initialStage(tx, pipelineId);
    if (!initial) throw Invalid(["stageId"], "Funil sem etapas");
    return initial;
  }
  const [stage] = await tx
    .select()
    .from(schema.stages)
    .where(and(eq(schema.stages.id, stageId), eq(schema.stages.pipelineId, pipelineId)));
  if (!stage) throw Invalid(["stageId"], "Etapa de outro funil");
  return stage;
}

const closedAtFor = (kind: schema.StageKind) => (kind === "open" ? null : new Date());

export const dealRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);

  const publish = (request: FastifyRequest, event: RealtimeEvent) =>
    app.realtime
      ?.publish(request.org.id, event)
      .catch((error) => request.log.warn({ error }, "falha ao publicar"));

  app.get("/api/org/deals", async (request) => {
    const query = listQuery.parse(request.query);
    const d = schema.deals;
    const c = schema.contacts;
    const cv = schema.conversations;
    const where: (SQL | undefined)[] = [];
    if (query.pipelineId) where.push(eq(d.pipelineId, query.pipelineId));
    if (query.stageId) where.push(eq(d.stageId, query.stageId));
    if (query.tag) where.push(arrayContains(d.tags, [query.tag]));
    if (query.assignedTo === "me") where.push(eq(d.assignedTo, request.user?.id ?? ""));
    else if (query.assignedTo === "none") where.push(isNull(d.assignedTo));
    else if (query.assignedTo) where.push(eq(d.assignedTo, query.assignedTo));
    if (query.from) where.push(gte(d.createdAt, new Date(query.from)));
    if (query.to) where.push(lt(d.createdAt, new Date(query.to)));
    if (query.q) {
      const like = `%${likeEscape(query.q)}%`;
      const digits = query.q.replace(/\D/g, "");
      where.push(
        or(
          ilike(c.name, like),
          ilike(d.title, like),
          digits.length >= 3 ? ilike(c.phone, `%${digits}%`) : undefined,
        ),
      );
    }
    return orgTx(request, async (tx) => {
      const rows = await tx
        .select({ deal: d })
        .from(d)
        .innerJoin(c, eq(c.id, d.contactId))
        .leftJoin(cv, eq(cv.id, d.conversationId))
        .where(and(...where))
        .orderBy(sql`coalesce(${cv.lastMessageAt}, ${d.createdAt}) desc`, desc(d.id))
        .limit(LIST_LIMIT);
      return presentDeals(
        tx,
        rows.map((r) => r.deal),
      );
    });
  });

  app.get("/api/org/deals/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    if (!isUuid(id)) throw NotFound();
    const deal = await orgTx(request, (tx) => presentDeal(tx, id));
    if (!deal) throw NotFound();
    return deal;
  });

  app.post("/api/org/deals", async (request, reply) => {
    const body = createBody.parse(request.body);
    await assertAssignee(request, body.assignedTo);
    const deal = await orgTx(request, async (tx) => {
      const pipeline = await writablePipeline(request, tx, body.pipelineId);
      const [contact] = isUuid(body.contactId)
        ? await tx.select().from(schema.contacts).where(eq(schema.contacts.id, body.contactId))
        : [];
      if (!contact) throw Invalid(["contactId"], "Escolha um contato");
      const stage = await stageOf(tx, pipeline.id, body.stageId);
      const [conv] = await tx
        .select({ id: schema.conversations.id })
        .from(schema.conversations)
        .where(eq(schema.conversations.contactId, contact.id))
        .orderBy(sql`${schema.conversations.lastMessageAt} desc nulls last`)
        .limit(1);
      const [row] = await tx
        .insert(schema.deals)
        .values({
          organizationId: request.org.id,
          pipelineId: pipeline.id,
          stageId: stage.id,
          contactId: contact.id,
          conversationId: conv?.id ?? null,
          title: body.title || contact.name,
          value: body.value ?? null,
          assignedTo: body.assignedTo ?? null,
          tags: body.tags ?? [],
          origin: "manual",
          closedAt: closedAtFor(stage.kind),
        })
        .returning();
      if (!row) throw new Error("falha ao criar o card");
      await schema.recordStageEvent(tx, {
        organizationId: request.org.id,
        contactId: contact.id,
        dealId: row.id,
        author: `user:${request.user?.id ?? ""}`,
        pipelineName: pipeline.name,
        from: null,
        to: { id: stage.id, name: stage.name, color: stage.color },
      });
      return presentDeal(tx, row.id);
    });
    if (!deal) throw new Error("card sumiu");
    await publish(request, {
      type: "deal.moved",
      dealId: deal.id,
      pipelineId: deal.pipelineId,
      stageId: deal.stageId,
    });
    return reply.code(201).send(deal);
  });

  app.patch("/api/org/deals/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    if (!isUuid(id)) throw NotFound();
    const body = patchBody.parse(request.body);
    await assertAssignee(request, body.assignedTo);

    const { deal, moved, releasedConversation } = await orgTx(request, async (tx) => {
      const [current] = await tx.select().from(schema.deals).where(eq(schema.deals.id, id));
      if (!current) throw NotFound();
      assertCanEditDeal(request, current, body);
      const source = await writablePipeline(request, tx, current.pipelineId).catch((error) => {
        throw error instanceof HttpError && error.statusCode === 422
          ? Forbidden("read_only")
          : error;
      });
      const target =
        body.pipelineId && body.pipelineId !== current.pipelineId
          ? await writablePipeline(request, tx, body.pipelineId)
          : source;
      const switching = target.id !== source.id;
      const stage = await stageOf(
        tx,
        target.id,
        body.stageId ?? (switching ? undefined : current.stageId),
      );

      const patch: Partial<typeof schema.deals.$inferInsert> = {};
      const moving = switching || stage.id !== current.stageId;
      if (moving) {
        const [from] = await tx
          .select()
          .from(schema.stages)
          .where(eq(schema.stages.id, current.stageId));
        Object.assign(patch, {
          pipelineId: target.id,
          stageId: stage.id,
          enteredStageAt: new Date(),
          closedAt: closedAtFor(stage.kind),
        });
        await schema.recordStageEvent(tx, {
          organizationId: request.org.id,
          contactId: current.contactId,
          dealId: current.id,
          author: `user:${request.user?.id ?? ""}`,
          pipelineName: target.name,
          from: from ? { id: from.id, name: from.name, color: from.color } : null,
          to: { id: stage.id, name: stage.name, color: stage.color },
          fromPipelineName: switching ? source.name : null,
        });
        // Card fechado à mão: a IA deixa de conduzir a conversa.
        if (stage.kind !== "open" && current.conversationId) {
          await tx
            .update(schema.conversations)
            .set({ aiHandling: false })
            .where(eq(schema.conversations.id, current.conversationId));
        }
      }
      if (body.title !== undefined) patch.title = body.title;
      if (body.value !== undefined) patch.value = body.value;
      if (body.assignedTo !== undefined) patch.assignedTo = body.assignedTo;
      if (body.tags !== undefined) patch.tags = body.tags;
      if (body.fields) patch.fields = { ...current.fields, ...body.fields };
      if (Object.keys(patch).length > 0) {
        await tx.update(schema.deals).set(patch).where(eq(schema.deals.id, current.id));
      }
      const releasedConversation = moving && stage.kind !== "open" ? current.conversationId : null;
      return { deal: await presentDeal(tx, current.id), moved: moving, releasedConversation };
    });
    if (!deal) throw NotFound();
    if (moved) {
      await publish(request, {
        type: "deal.moved",
        dealId: deal.id,
        pipelineId: deal.pipelineId,
        stageId: deal.stageId,
      });
    }
    // Card fechado à mão: a caixa libera o compositor nas outras telas abertas.
    if (releasedConversation) {
      await publish(request, {
        type: "conversation.updated",
        conversationId: releasedConversation,
      });
    }
    return deal;
  });
};
