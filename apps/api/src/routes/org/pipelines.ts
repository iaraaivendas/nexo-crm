import * as schema from "@nexo/db";
import { count, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { Conflict, Forbidden, Invalid, NotFound } from "../../lib/errors.ts";
import { assertPlanLimit, lockPlanLimit } from "../../lib/plan-guard.ts";
import { findPipeline, presentPipeline, presentPipelines } from "../../pipelines/present.ts";
import { orgTx, requireOrg, requireRole } from "../../plugins/org-context.ts";

const idParams = z.object({ id: z.string() });
const isUuid = (s: string) => z.uuid().safeParse(s).success;

const createBody = z.object({ name: z.string().trim().min(1).max(80) });
const patchBody = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  isDefault: z.boolean().optional(),
  autoCreateDeals: z.boolean().optional(),
  archivedAt: z.iso.datetime({ offset: true }).nullable().optional(),
});
const stageInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(60),
  key: z.string().trim().max(60).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  order: z.number().int().optional(),
  kind: z.enum(["open", "won", "lost"]),
  isInitial: z.boolean(),
});
const stagesBody = z.union([z.array(stageInput), z.object({ stages: z.array(stageInput) })]);

/** Chave estável a partir do nome: "Pré-reservado" → "pre_reservado". */
export const stageKey = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "etapa";

async function activeCount(tx: schema.Tx) {
  const [row] = await tx
    .select({ n: count() })
    .from(schema.pipelines)
    .where(isNull(schema.pipelines.archivedAt));
  return row?.n ?? 0;
}

export const pipelineRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);
  const admin = { preHandler: requireRole("admin") };

  async function load(request: FastifyRequest, tx: schema.Tx) {
    const { id } = idParams.parse(request.params);
    if (!isUuid(id)) throw NotFound();
    const pipeline = await findPipeline(tx, id);
    if (!pipeline) throw NotFound();
    const readOnly = await schema.readOnlyPipelineIds(
      tx,
      request.org.id,
      request.org.limits.pipelines,
    );
    return { pipeline, readOnly: readOnly.has(pipeline.id) };
  }

  app.get("/api/org/pipelines", (request) =>
    orgTx(request, (tx) => presentPipelines(tx, request.org)),
  );

  app.post("/api/org/pipelines", admin, async (request, reply) => {
    const body = createBody.parse(request.body);
    const pipeline = await orgTx(request, async (tx) => {
      // Contar e criar sob a trava de funis da organização (pedidos simultâneos passariam do plano).
      await lockPlanLimit(tx, request.org.id, "pipelines");
      assertPlanLimit(request.org, "pipelines", (await activeCount(tx)) + 1);
      const [current] = await tx
        .select({ id: schema.pipelines.id })
        .from(schema.pipelines)
        .where(eq(schema.pipelines.isDefault, true));
      const created = await schema.createPipeline(tx, request.org.id, {
        name: body.name,
        isDefault: !current,
      });
      return presentPipeline(tx, request.org, created.id);
    });
    return reply.code(201).send(pipeline);
  });

  app.patch("/api/org/pipelines/:id", admin, async (request) => {
    const body = patchBody.parse(request.body);
    return orgTx(request, async (tx) => {
      const { pipeline, readOnly } = await load(request, tx);
      // Só leitura ainda pode ser arquivado: é assim que a org volta a caber no plano.
      const onlyArchiving = Object.keys(body).length === 1 && body.archivedAt;
      if (readOnly && !onlyArchiving) throw Forbidden("read_only");

      const patch: Partial<typeof schema.pipelines.$inferInsert> = {};
      if (body.name !== undefined) patch.name = body.name;
      if (body.autoCreateDeals !== undefined) patch.autoCreateDeals = body.autoCreateDeals;

      const archived = body.archivedAt === undefined ? pipeline.archivedAt : body.archivedAt;
      if (body.archivedAt !== undefined) {
        if (body.archivedAt && !pipeline.archivedAt) {
          if (pipeline.isDefault) throw Conflict("default_pipeline");
          patch.archivedAt = new Date();
        } else if (body.archivedAt === null && pipeline.archivedAt) {
          await lockPlanLimit(tx, request.org.id, "pipelines");
          assertPlanLimit(request.org, "pipelines", (await activeCount(tx)) + 1);
          patch.archivedAt = null;
        }
      }

      if (body.isDefault === true && !pipeline.isDefault) {
        if (archived) throw Conflict("default_pipeline");
        await tx
          .update(schema.pipelines)
          .set({ isDefault: false })
          .where(eq(schema.pipelines.isDefault, true));
        patch.isDefault = true;
      } else if (body.isDefault === false && pipeline.isDefault) {
        // O padrão só muda escolhendo outro funil como padrão.
        throw Conflict("default_pipeline");
      }

      if (Object.keys(patch).length > 0) {
        await tx.update(schema.pipelines).set(patch).where(eq(schema.pipelines.id, pipeline.id));
      }
      return presentPipeline(tx, request.org, pipeline.id);
    });
  });

  app.put("/api/org/pipelines/:id/stages", admin, async (request) =>
    orgTx(request, async (tx) => {
      const { pipeline, readOnly } = await load(request, tx);
      if (readOnly) throw Forbidden("read_only");
      const parsed = stagesBody.parse(request.body);
      const input = Array.isArray(parsed) ? parsed : parsed.stages;
      if (input.length === 0) throw Invalid(["stages"], "Inclua ao menos uma etapa");
      assertPlanLimit(request.org, "stagesPerPipeline", input.length);
      if (input.filter((s) => s.isInitial).length !== 1) {
        throw Invalid(["stages"], "Marque uma etapa inicial");
      }
      const wanted = input.map((s, order) => ({
        ...s,
        key: s.key || stageKey(s.name),
        order,
      }));
      if (new Set(wanted.map((s) => s.key)).size !== wanted.length) {
        throw Invalid(["stages"], "Duas etapas com a mesma chave");
      }

      const current = await tx
        .select()
        .from(schema.stages)
        .where(eq(schema.stages.pipelineId, pipeline.id));
      const currentBy = new Map(current.map((s) => [s.id, s]));
      for (const s of wanted) {
        if (s.id && !currentBy.has(s.id)) throw Invalid(["stages", "id"], "Etapa de outro funil");
      }

      const agents = await tx
        .select({ stageMap: schema.agents.stageMap })
        .from(schema.agents)
        .where(eq(schema.agents.pipelineId, pipeline.id));
      const mapped = new Set(agents.flatMap((a) => Object.values(a.stageMap)));
      const keptKey = new Map(wanted.filter((s) => s.id).map((s) => [s.id, s.key]));
      const removed = current.filter((s) => !keptKey.has(s.id));

      // Etapa do mapa de um agente não sai nem muda de chave.
      for (const s of current) {
        const next = keptKey.get(s.id);
        if (mapped.has(s.key) && next !== s.key) throw Conflict("stage_in_use", { stageId: s.id });
      }
      if (removed.length > 0) {
        const withDeals = await tx
          .select({ stageId: schema.deals.stageId, n: count() })
          .from(schema.deals)
          .where(
            inArray(
              schema.deals.stageId,
              removed.map((s) => s.id),
            ),
          )
          .groupBy(schema.deals.stageId);
        const first = withDeals[0];
        if (first) throw Conflict("stage_has_deals", { stageId: first.stageId, count: first.n });
        await tx.delete(schema.stages).where(
          inArray(
            schema.stages.id,
            removed.map((s) => s.id),
          ),
        );
      }

      // Duas fases: chaves provisórias evitam colisão no índice único ao trocar chaves.
      for (const s of wanted) {
        if (s.id) {
          await tx
            .update(schema.stages)
            .set({ key: `__${s.id}` })
            .where(eq(schema.stages.id, s.id));
        }
      }
      for (const s of wanted) {
        const values = {
          name: s.name,
          key: s.key,
          color: s.color,
          order: s.order,
          kind: s.kind,
          isInitial: s.isInitial,
        };
        if (s.id) {
          await tx.update(schema.stages).set(values).where(eq(schema.stages.id, s.id));
        } else {
          await tx
            .insert(schema.stages)
            .values({ ...values, organizationId: request.org.id, pipelineId: pipeline.id });
        }
      }
      return presentPipeline(tx, request.org, pipeline.id);
    }),
  );
};

/** Funil onde o card pode ser escrito: existe, não arquivado e dentro do limite. */
export async function writablePipeline(request: FastifyRequest, tx: schema.Tx, id: string) {
  const pipeline = isUuid(id) ? await findPipeline(tx, id) : undefined;
  if (!pipeline) throw Invalid(["pipelineId"], "Escolha um funil");
  const readOnly = await schema.readOnlyPipelineIds(
    tx,
    request.org.id,
    request.org.limits.pipelines,
  );
  if (pipeline.archivedAt || readOnly.has(pipeline.id)) throw Forbidden("read_only");
  return pipeline;
}
