import { randomUUID } from "node:crypto";
import * as schema from "@nexo/db";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedRa15 } from "../scripts/seed-ra15.ts";
import { createTestApp, seedOrganization, type TestContext } from "./helpers.ts";

let ctx: TestContext;
beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

describe("seed:ra15 <orgId>", () => {
  it("cria o funil da Ana como padrão, com as etapas RA-15; rodar de novo não duplica", async () => {
    const org = await seedOrganization(ctx.db, { plan: "profissional" });
    const vendas = await schema.withOrg(ctx.db, org.id, (tx) =>
      schema.createPipeline(tx, org.id, { name: "Vendas", isDefault: true }),
    );

    const first = await seedRa15(ctx.db, org.id);
    expect(first.created).toBe(true);
    const again = await seedRa15(ctx.db, org.id);
    expect(again).toEqual({ created: false, pipelineId: first.pipelineId });

    const pipelines = await schema.withOrg(ctx.db, org.id, (tx) =>
      tx.select().from(schema.pipelines).orderBy(asc(schema.pipelines.createdAt)),
    );
    expect(pipelines.map((p) => [p.name, p.isDefault, p.autoCreateDeals])).toEqual([
      ["Vendas", false, false],
      ["Atendimento Ana", true, true],
    ]);
    expect(pipelines[0]?.id).toBe(vendas.id);
    const stages = await schema.withOrg(ctx.db, org.id, (tx) =>
      tx
        .select({ key: schema.stages.key })
        .from(schema.stages)
        .where(eq(schema.stages.pipelineId, first.pipelineId))
        .orderBy(asc(schema.stages.order)),
    );
    expect(stages.map((s) => s.key)).toEqual(schema.RA15_STAGES.map((s) => s.key));
  });

  it("organização inexistente → erro claro, nada gravado", async () => {
    await expect(seedRa15(ctx.db, randomUUID())).rejects.toThrow(/não existe/);
    const all = await schema.withSuperadmin(ctx.db, (tx) => tx.select().from(schema.pipelines));
    expect(all).toHaveLength(0);
  });
});
