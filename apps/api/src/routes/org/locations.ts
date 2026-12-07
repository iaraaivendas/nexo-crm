import * as schema from "@nexo/db";
import { and, asc, eq, gte, isNull, ne } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { toMinutes } from "../../agenda/hours.ts";
import { presentLocation } from "../../agenda/present.ts";
import { Conflict, NotFound } from "../../lib/errors.ts";
import { orgTx, requireOrg, requireRole } from "../../plugins/org-context.ts";

const idParams = z.object({ id: z.string() });
const isUuid = (s: string) => z.uuid().safeParse(s).success;

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const range = z
  .object({ start: hm, end: hm })
  .refine((r) => r.start < r.end, { message: "O fim vem depois do início", path: ["end"] });
const dayRanges = z
  .array(range)
  .max(6)
  .refine(
    (list) => {
      const sorted = [...list].sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
      return sorted.every(
        (r, i) => i === 0 || toMinutes(r.start) >= toMinutes(sorted[i - 1]?.end ?? "00:00"),
      );
    },
    { message: "Faixas do mesmo dia não podem se sobrepor" },
  );
const openingHours = z.partialRecord(z.enum(["0", "1", "2", "3", "4", "5", "6"]), dayRanges);
const locationBody = z.object({
  name: z.string().trim().min(1).max(80),
  address: z.string().trim().max(300).nullable().optional(),
  openingHours,
});
const patchBody = locationBody.partial();

export const locationRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);
  const admin = { preHandler: requireRole("admin") };

  /** Unidade ativa da organização (RLS) ou 404. */
  async function load(request: FastifyRequest, tx: schema.Tx) {
    const { id } = idParams.parse(request.params);
    if (!isUuid(id)) throw NotFound();
    const l = schema.locations;
    const [row] = await tx
      .select()
      .from(l)
      .where(and(eq(l.id, id), isNull(l.archivedAt)));
    if (!row) throw NotFound();
    return row;
  }

  app.get("/api/org/locations", (request) =>
    orgTx(request, async (tx) => {
      const l = schema.locations;
      const rows = await tx
        .select()
        .from(l)
        .where(isNull(l.archivedAt))
        .orderBy(asc(l.name), asc(l.id));
      return rows.map(presentLocation);
    }),
  );

  app.post("/api/org/locations", admin, async (request, reply) => {
    const body = locationBody.parse(request.body);
    const row = await orgTx(request, async (tx) => {
      const [created] = await tx
        .insert(schema.locations)
        .values({
          organizationId: request.org.id,
          name: body.name,
          address: body.address || null,
          openingHours: body.openingHours,
        })
        .returning();
      if (!created) throw new Error("falha ao criar a unidade");
      return created;
    });
    return reply.code(201).send(presentLocation(row));
  });

  app.patch("/api/org/locations/:id", admin, async (request) => {
    const body = patchBody.parse(request.body);
    const row = await orgTx(request, async (tx) => {
      const current = await load(request, tx);
      const [updated] = await tx
        .update(schema.locations)
        .set({
          ...(body.name !== undefined && { name: body.name }),
          ...(body.address !== undefined && { address: body.address || null }),
          ...(body.openingHours !== undefined && { openingHours: body.openingHours }),
        })
        .where(eq(schema.locations.id, current.id))
        .returning();
      return updated ?? current;
    });
    return presentLocation(row);
  });

  /** Arquiva (o histórico dos agendamentos continua apontando para ela). */
  app.delete("/api/org/locations/:id", admin, async (request, reply) => {
    await orgTx(request, async (tx) => {
      const current = await load(request, tx);
      const a = schema.appointments;
      const [future] = await tx
        .select({ id: a.id })
        .from(a)
        .where(
          and(eq(a.locationId, current.id), gte(a.startsAt, new Date()), ne(a.status, "cancelado")),
        )
        .limit(1);
      if (future) throw Conflict("location_in_use");
      await tx
        .update(schema.locations)
        .set({ archivedAt: new Date() })
        .where(eq(schema.locations.id, current.id));
    });
    return reply.code(204).send();
  });
};
