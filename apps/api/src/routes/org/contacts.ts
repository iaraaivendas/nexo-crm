import * as schema from "@nexo/db";
import { normalizePhone } from "@nexo/shared";
import { asc, desc, eq, sql } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { loadContactList } from "../../contacts/list.ts";
import { presentContactDetail } from "../../contacts/present.ts";
import { loadTimeline } from "../../contacts/timeline.ts";
import { assertCanEditContact } from "../../deals/permissions.ts";
import { loadConversations } from "../../inbox/conversations.ts";
import { Conflict, Invalid, NotFound } from "../../lib/errors.ts";
import { orgTx, requireOrg } from "../../plugins/org-context.ts";

const idParams = z.object({ id: z.string() });
const isUuid = (s: string) => z.uuid().safeParse(s).success;
type Facet = { name: string; count: number };

const fieldValue = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);
const patchBody = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  /** Só para contato que ainda não conversa no WhatsApp: lá o número é o da conversa. */
  phone: z.string().trim().min(1).max(40).optional(),
  email: z.email().max(200).nullable().optional(),
  origin: z.string().trim().max(100).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(50).optional(),
  notes: z.string().max(5000).nullable().optional(),
  /** Campos do módulo IA (procedimento, unidade, temperatura…): juntam-se aos existentes. */
  fields: z.record(z.string().max(60), fieldValue).optional(),
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  tag: z.string().trim().max(50).optional(),
  stageId: z.uuid().optional(),
  origin: z.string().trim().max(100).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
const createBody = z.object({
  name: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(1).max(40),
  email: z.email().max(200).nullable().optional(),
  origin: z.string().trim().max(100).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(50).optional(),
  notes: z.string().max(5000).nullable().optional(),
});
const TIMELINE_TYPES = [
  "mensagem",
  "etapa",
  "handoff",
  "agendamento",
  "atribuicao",
  "edicao",
  "sistema",
] as const;
const timelineQuery = z.object({
  type: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(",").filter(Boolean) : null))
    .pipe(z.array(z.enum(TIMELINE_TYPES)).nullable()),
});

export const contactRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);

  async function load(request: FastifyRequest) {
    const { id } = idParams.parse(request.params);
    if (!isUuid(id)) throw NotFound();
    const [contact] = await orgTx(request, (tx) =>
      tx.select().from(schema.contacts).where(eq(schema.contacts.id, id)).limit(1),
    );
    if (!contact) throw NotFound();
    return contact;
  }

  app.get("/api/org/contacts", async (request) => {
    const { limit, offset, ...filters } = listQuery.parse(request.query);
    return orgTx(request, (tx) => loadContactList(tx, filters, { limit, offset }));
  });

  /** Tags e origens em uso, com quantos contatos têm cada uma, para os filtros da lista. */
  app.get("/api/org/contacts/facets", async (request) =>
    orgTx(request, async (tx) => {
      const tags = await tx.execute(
        sql`select t.name, count(*)::int as count
            from contacts c, unnest(c.tags) as t(name)
            group by t.name order by count desc, t.name`,
      );
      const origins = await tx.execute(
        sql`select origin as name, count(*)::int as count from contacts
            where origin is not null and origin <> ''
            group by origin order by count desc, origin`,
      );
      return { tags: tags.rows as Facet[], origins: origins.rows as Facet[] };
    }),
  );

  app.post("/api/org/contacts", async (request, reply) => {
    const body = createBody.parse(request.body);
    const phone = normalizePhone(body.phone);
    if (!phone) throw Invalid(["phone"], "Telefone inválido");
    const detail = await orgTx(request, async (tx) => {
      const [existing] = await tx
        .select({ id: schema.contacts.id })
        .from(schema.contacts)
        .where(eq(schema.contacts.phone, phone));
      if (existing) throw Conflict("duplicate", { existingId: existing.id });
      const [contact] = await tx
        .insert(schema.contacts)
        .values({
          organizationId: request.org.id,
          name: body.name,
          phone,
          email: body.email ?? null,
          origin: body.origin ?? null,
          tags: body.tags ?? [],
          notes: body.notes ?? null,
        })
        .returning();
      if (!contact) throw new Error("falha ao criar o contato");
      return presentContactDetail(tx, contact);
    });
    return reply.code(201).send(detail);
  });

  app.get("/api/org/contacts/:id/timeline", async (request) => {
    const { type } = timelineQuery.parse(request.query);
    const contact = await load(request);
    const types = type?.flatMap((t) => (t === "sistema" ? (["sistema", "sync"] as const) : [t]));
    return orgTx(request, (tx) => loadTimeline(tx, contact, types ?? null));
  });

  app.post("/api/org/contacts/:id/conversations", async (request) => {
    const contact = await load(request);
    const id = await orgTx(request, async (tx) => {
      const cv = schema.conversations;
      const [current] = await tx
        .select()
        .from(cv)
        .where(eq(cv.contactId, contact.id))
        .orderBy(sql`${cv.lastMessageAt} desc nulls last`, desc(cv.createdAt))
        .limit(1);
      if (current) {
        if (current.status === "resolvida") {
          await tx
            .update(cv)
            .set({ status: "aberta", resolvedAt: null })
            .where(eq(cv.id, current.id));
        }
        return current.id;
      }
      const wc = schema.whatsappConnections;
      const [connection] = await tx
        .select({ id: wc.id })
        .from(wc)
        .orderBy(sql`${wc.status} = 'connected' desc`, asc(wc.createdAt))
        .limit(1);
      if (!connection) throw Conflict("no_connection");
      const [created] = await tx
        .insert(cv)
        .values({
          organizationId: request.org.id,
          contactId: contact.id,
          connectionId: connection.id,
        })
        .returning({ id: cv.id });
      if (!created) throw new Error("falha ao abrir a conversa");
      await schema.ensureAutoDeal(tx, request.org.id, contact.id, created.id);
      return created.id;
    });
    await app.realtime
      ?.publish(request.org.id, { type: "conversation.updated", conversationId: id })
      .catch((error) => request.log.warn({ error }, "falha ao publicar"));
    const [view] = await orgTx(request, (tx) =>
      loadConversations(tx, eq(schema.conversations.id, id)),
    );
    if (!view) throw NotFound();
    return view;
  });

  app.get("/api/org/contacts/:id", async (request) => {
    const contact = await load(request);
    return orgTx(request, (tx) => presentContactDetail(tx, contact));
  });

  app.patch("/api/org/contacts/:id", async (request) => {
    const body = patchBody.parse(request.body);
    const current = await load(request);

    const patch: Partial<typeof schema.contacts.$inferInsert> = {};
    const changed: string[] = [];
    let phone: string | null = null;
    if (body.phone !== undefined) {
      phone = normalizePhone(body.phone);
      if (!phone) throw Invalid(["phone"], "Telefone inválido");
      if (phone === current.phone) phone = null;
    }
    for (const key of ["name", "email", "origin", "tags", "notes"] as const) {
      if (body[key] !== undefined && !same(body[key], current[key])) {
        Object.assign(patch, { [key]: body[key] });
        changed.push(key);
      }
    }
    if (body.fields) {
      const merged = { ...current.fields, ...body.fields };
      if (!same(merged, current.fields)) {
        patch.fields = merged;
        changed.push(
          ...Object.keys(body.fields)
            .filter((k) => !same(body.fields?.[k], current.fields[k]))
            .map((k) => `fields.${k}`),
        );
      }
    }

    return orgTx(request, async (tx) => {
      await assertCanEditContact(request, tx, current.id);
      if (phone) {
        // trocar o número de quem já conversa desviaria as respostas e duplicaria o contato
        const [talking] = await tx
          .select({ id: schema.conversations.id })
          .from(schema.conversations)
          .where(eq(schema.conversations.contactId, current.id))
          .limit(1);
        if (talking) throw Conflict("phone_locked");
        const [existing] = await tx
          .select({ id: schema.contacts.id })
          .from(schema.contacts)
          .where(eq(schema.contacts.phone, phone));
        if (existing) throw Conflict("duplicate", { existingId: existing.id });
        patch.phone = phone;
        changed.push("phone");
      }
      let contact = current;
      if (changed.length > 0) {
        const [updated] = await tx
          .update(schema.contacts)
          .set(patch)
          .where(eq(schema.contacts.id, current.id))
          .returning();
        contact = updated ?? current;
        await tx.insert(schema.timelineEvents).values({
          organizationId: request.org.id,
          contactId: current.id,
          type: "edicao",
          author: `user:${request.user?.id ?? ""}`,
          data: { fields: changed },
        });
        await app.realtime
          ?.publish(request.org.id, { type: "contact.updated", contactId: current.id })
          .catch((error) => request.log.warn({ error }, "falha ao publicar"));
      }
      return presentContactDetail(tx, contact);
    });
  });
};
