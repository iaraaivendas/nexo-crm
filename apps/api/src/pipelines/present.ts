import type { Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import { asc, count, eq, sql } from "drizzle-orm";
import type { OrgContext } from "../plugins/auth.ts";

/** `Pipeline[]` do contrato: ativos primeiro, depois arquivados; cada grupo do mais antigo. */
export async function presentPipelines(tx: Tx, org: OrgContext) {
  const p = schema.pipelines;
  const [pipelines, stages, agents, dealCounts, readOnly] = await Promise.all([
    tx.select().from(p).orderBy(sql`${p.archivedAt} is not null`, asc(p.createdAt), asc(p.id)),
    tx.select().from(schema.stages).orderBy(asc(schema.stages.order)),
    tx
      .select({ pipelineId: schema.agents.pipelineId, stageMap: schema.agents.stageMap })
      .from(schema.agents),
    tx
      .select({ pipelineId: schema.deals.pipelineId, n: count() })
      .from(schema.deals)
      .groupBy(schema.deals.pipelineId),
    schema.readOnlyPipelineIds(tx, org.id, org.limits.pipelines),
  ]);
  const countBy = new Map(dealCounts.map((d) => [d.pipelineId, d.n]));
  return pipelines.map((pipeline) => {
    const mine = agents.filter((a) => a.pipelineId === pipeline.id);
    const mapped = new Set(mine.flatMap((a) => Object.values(a.stageMap)));
    return {
      id: pipeline.id,
      name: pipeline.name,
      isDefault: pipeline.isDefault,
      autoCreateDeals: pipeline.autoCreateDeals,
      archivedAt: pipeline.archivedAt?.toISOString() ?? null,
      readOnly: readOnly.has(pipeline.id),
      usedByAgent: mine.length > 0,
      dealCount: countBy.get(pipeline.id) ?? 0,
      stages: stages
        .filter((s) => s.pipelineId === pipeline.id)
        .map((s) => ({
          id: s.id,
          name: s.name,
          key: s.key,
          color: s.color,
          order: s.order,
          kind: s.kind,
          isInitial: s.isInitial,
          usedByAgent: mapped.has(s.key),
        })),
    };
  });
}

export type PipelineView = Awaited<ReturnType<typeof presentPipelines>>[number];

export async function presentPipeline(tx: Tx, org: OrgContext, id: string) {
  const all = await presentPipelines(tx, org);
  const found = all.find((p) => p.id === id);
  if (!found) throw new Error("funil sumiu");
  return found;
}

/** Funil da org (RLS) ou `undefined`. */
export async function findPipeline(tx: Tx, id: string) {
  const [row] = await tx.select().from(schema.pipelines).where(eq(schema.pipelines.id, id));
  return row;
}
