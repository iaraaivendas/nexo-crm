import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { NotFound } from "../../lib/errors.ts";
import { orgTx, requireOrg } from "../../plugins/org-context.ts";

const idParams = z.object({ id: z.string() });
const isUuid = (s: string) => z.uuid().safeParse(s).success;

export const contactRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);

  app.get("/api/org/contacts/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    if (!isUuid(id)) throw NotFound();
    const [contact] = await orgTx(request, (tx) =>
      tx.select().from(schema.contacts).where(eq(schema.contacts.id, id)).limit(1),
    );
    if (!contact) throw NotFound();
    return contact;
  });
};
