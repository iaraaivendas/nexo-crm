import multipart from "@fastify/multipart";
import * as schema from "@nexo/db";
import { and, desc, eq, lt } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  type ConversationFilter,
  conversationCounts,
  filterCondition,
  loadConversations,
  searchCondition,
  toSummary,
} from "../../inbox/conversations.ts";
import { createOutgoingMessage, deliverMessage, type OutgoingFile } from "../../inbox/deliver.ts";
import { presentMessages } from "../../inbox/present.ts";
import { Conflict, HttpError, Invalid, NotFound } from "../../lib/errors.ts";
import { orgTx, requireOrg } from "../../plugins/org-context.ts";
import { perUserRateLimit } from "../../plugins/rate-limit.ts";

const idParams = z.object({ id: z.uuid() });
const listQuery = z.object({
  filter: z
    .enum(["todas", "minhas", "nao_atribuidas", "aguardando", "resolvidas"])
    .default("todas"),
  q: z.string().max(100).optional(),
});
const pageQuery = z.object({ before: z.iso.datetime().optional() });
const patchBody = z
  .object({
    assignedTo: z.string().min(1).nullable().optional(),
    status: z.enum(["aberta", "resolvida"]).optional(),
  })
  .refine((b) => b.assignedTo !== undefined || b.status !== undefined, "nada para alterar");
const textBody = z.object({ text: z.string().trim().min(1).max(4096) });

const PAGE = 50;
const MAX_FILE = 16 * 1024 * 1024;

export const conversationRoutes: FastifyPluginAsync = async (app) => {
  await app.register(multipart, {
    limits: { fileSize: MAX_FILE, files: 1, fields: 5 },
    throwFileSizeLimit: true,
  });
  app.addHook("preHandler", requireOrg);
  const sendLimit = perUserRateLimit({ max: 30, windowMs: 60_000 });
  // Entregas em andamento: ao desligar, a API espera terminarem antes de fechar o banco.
  const pending = new Set<Promise<unknown>>();
  app.addHook("onClose", async () => {
    await Promise.allSettled(pending);
  });

  const parseId = (request: FastifyRequest) => {
    const parsed = idParams.safeParse(request.params);
    if (!parsed.success) throw NotFound();
    return parsed.data.id;
  };

  async function detail(request: FastifyRequest, id: string) {
    const [view] = await orgTx(request, (tx) =>
      loadConversations(tx, eq(schema.conversations.id, id)),
    );
    if (!view) throw NotFound();
    return view;
  }

  async function conversationRow(request: FastifyRequest, id: string) {
    const [row] = await orgTx(request, (tx) =>
      tx.select().from(schema.conversations).where(eq(schema.conversations.id, id)),
    );
    if (!row) throw NotFound();
    return row;
  }

  const publish = (request: FastifyRequest, conversationId: string) =>
    app.realtime
      ?.publish(request.org.id, { type: "conversation.updated", conversationId })
      .catch((error) => request.log.warn({ error }, "falha ao publicar"));

  app.get("/api/org/conversations", async (request) => {
    const { filter, q } = listQuery.parse(request.query);
    const where = and(
      filterCondition(filter as ConversationFilter, request.user?.id ?? ""),
      searchCondition(q),
    );
    const list = await orgTx(request, (tx) => loadConversations(tx, where));
    return list.map(toSummary);
  });

  app.get("/api/org/conversations/counts", (request) =>
    orgTx(request, (tx) => conversationCounts(tx, request.user?.id ?? "")),
  );

  app.get("/api/org/conversations/:id", (request) => detail(request, parseId(request)));

  app.patch("/api/org/conversations/:id", async (request) => {
    const id = parseId(request);
    const body = patchBody.parse(request.body);
    const current = await conversationRow(request, id);
    const me = request.user?.id ?? "";

    if (body.assignedTo) {
      const [member] = await app.db
        .select({ id: schema.member.id })
        .from(schema.member)
        .where(
          and(
            eq(schema.member.organizationId, request.org.id),
            eq(schema.member.userId, body.assignedTo),
            eq(schema.member.active, true),
          ),
        );
      if (!member) throw new HttpError(422, { error: "invalid_assignee" });
    }

    await orgTx(request, async (tx) => {
      const patch: Partial<typeof schema.conversations.$inferInsert> = {};
      if (body.assignedTo !== undefined) patch.assignedTo = body.assignedTo;
      if (body.status === "resolvida" && current.status !== "resolvida") {
        Object.assign(patch, { status: "resolvida", resolvedAt: new Date(), unread: 0 });
      }
      if (body.status === "aberta" && current.status !== "aberta") {
        Object.assign(patch, { status: "aberta", resolvedAt: null });
      }
      if (Object.keys(patch).length === 0) return;
      await tx.update(schema.conversations).set(patch).where(eq(schema.conversations.id, id));
      if (body.assignedTo !== undefined && body.assignedTo !== current.assignedTo) {
        await tx.insert(schema.timelineEvents).values({
          organizationId: request.org.id,
          contactId: current.contactId,
          type: "atribuicao",
          author: `user:${me}`,
          data: { conversationId: id, from: current.assignedTo, to: body.assignedTo },
        });
      }
    });
    await publish(request, id);
    return detail(request, id);
  });

  app.post("/api/org/conversations/:id/read", async (request, reply) => {
    const id = parseId(request);
    await conversationRow(request, id);
    await orgTx(request, (tx) =>
      tx.update(schema.conversations).set({ unread: 0 }).where(eq(schema.conversations.id, id)),
    );
    await publish(request, id);
    return reply.code(204).send();
  });

  app.get("/api/org/conversations/:id/messages", async (request) => {
    const id = parseId(request);
    const { before } = pageQuery.parse(request.query);
    await conversationRow(request, id);
    const m = schema.messages;
    return orgTx(request, async (tx) => {
      const rows = await tx
        .select()
        .from(m)
        .where(and(eq(m.conversationId, id), before ? lt(m.sentAt, new Date(before)) : undefined))
        .orderBy(desc(m.sentAt), desc(m.createdAt))
        .limit(PAGE + 1);
      const page = rows.slice(0, PAGE).reverse();
      const items = await presentMessages(tx, app.storage, page);
      return {
        items,
        nextBefore: rows.length > PAGE ? (items[0]?.sentAt ?? null) : null,
      };
    });
  });

  app.post(
    "/api/org/conversations/:id/messages",
    { preHandler: sendLimit },
    async (request, reply) => {
      const id = parseId(request);
      let text: string | null = null;
      let file: OutgoingFile | undefined;

      if (request.isMultipart()) {
        // Lê todas as partes, em qualquer ordem: a legenda pode vir antes ou depois do arquivo.
        let caption = "";
        try {
          for await (const part of request.parts()) {
            if (part.type === "file") {
              const body = await part.toBuffer();
              file ??= {
                body,
                mimetype: part.mimetype || "application/octet-stream",
                fileName: part.filename || "arquivo",
              };
            } else if (part.fieldname === "text") {
              caption = String(part.value);
            }
          }
        } catch (error) {
          if (error instanceof app.multipartErrors.RequestFileTooLargeError) {
            throw new HttpError(413, { error: "file_too_large", maxBytes: MAX_FILE });
          }
          throw error;
        }
        if (!file) throw Invalid(["file"], "arquivo obrigatório");
        text = caption.trim() ? caption.trim().slice(0, 1024) : null;
      } else {
        text = textBody.parse(request.body).text;
      }

      const conversation = await conversationRow(request, id);
      if (conversation.aiHandling) throw Conflict("ai_handling");

      const created = await createOutgoingMessage(app, {
        organizationId: request.org.id,
        conversation,
        userId: request.user?.id ?? "",
        text,
        file,
      });
      // Responde já com "enviando"; a entrega à Evolution segue em segundo plano e o resultado
      // chega à tela pelo tempo real (message.updated), sem travar o compositor.
      const [view] = await orgTx(request, (tx) => presentMessages(tx, app.storage, [created]));
      const organizationId = request.org.id;
      const delivery = deliverMessage(app, organizationId, created.id)
        .catch((error) => request.log.error({ err: error, messageId: created.id }, "envio falhou"))
        .finally(() => pending.delete(delivery));
      pending.add(delivery);
      return reply.code(201).send(view);
    },
  );

  app.post("/api/org/messages/:id/retry", { preHandler: sendLimit }, async (request) => {
    const id = parseId(request);
    const m = schema.messages;
    const [row] = await orgTx(request, (tx) => tx.select().from(m).where(eq(m.id, id)));
    if (!row) throw NotFound();
    if (row.status !== "falhou" || !row.author.startsWith("user:")) throw Conflict("not_failed");
    const [conversation] = await orgTx(request, (tx) =>
      tx.select().from(schema.conversations).where(eq(schema.conversations.id, row.conversationId)),
    );
    if (conversation?.aiHandling) throw Conflict("ai_handling");
    await orgTx(request, (tx) =>
      tx.update(m).set({ status: "enviando", error: null }).where(eq(m.id, id)),
    );
    const sent = await deliverMessage(app, request.org.id, id);
    const [view] = await orgTx(request, (tx) => presentMessages(tx, app.storage, [sent]));
    return view;
  });
};
