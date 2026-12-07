import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { presentContactDetail } from "../../contacts/present.ts";
import { NotFound } from "../../lib/errors.ts";
import { orgTx, requireOrg } from "../../plugins/org-context.ts";

const idParams = z.object({ id: z.string() });
const isUuid = (s: string) => z.uuid().safeParse(s).success;

const fieldValue = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);
const patchBody = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  email: z.email().max(200).nullable().optional(),
  origin: z.string().trim().max(100).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(50).optional(),
  notes: z.string().max(5000).nullable().optional(),
  /** Campos do módulo IA (procedimento, unidade, temperatura…): juntam-se aos existentes. */
  fields: z.record(z.string().max(60), fieldValue).optional(),
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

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

  app.get("/api/org/contacts/:id", async (request) => {
    const contact = await load(request);
    return orgTx(request, (tx) => presentContactDetail(tx, contact));
  });

  app.patch("/api/org/contacts/:id", async (request) => {
    const body = patchBody.parse(request.body);
    const current = await load(request);

    const patch: Partial<typeof schema.contacts.$inferInsert> = {};
    const changed: string[] = [];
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
