import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../src/client.ts";
import { createPipeline, ensureAutoDeal, readOnlyPipelineIds } from "../src/pipelines.ts";
import * as schema from "../src/schema/index.ts";
import { seedPipelineRa15 } from "../src/seeds/pipeline-ra15.ts";
import { withOrg } from "../src/with-org.ts";
import { TEST_DATABASE_URL, truncateAll } from "./setup.ts";

const db = createDb(TEST_DATABASE_URL);
afterAll(() => db.$client.end());

let orgId: string;
let contactId: string;
let conversationId: string;

beforeEach(async () => {
  await truncateAll(db);
  orgId = randomUUID();
  await db
    .insert(schema.organization)
    .values({ id: orgId, name: "Org", slug: `s-${orgId.slice(0, 8)}`, createdAt: new Date() });
  await withOrg(db, orgId, async (tx) => {
    const [c] = await tx
      .insert(schema.contacts)
      .values({ organizationId: orgId, name: "Paciente", phone: "+5551900000001" })
      .returning();
    const [conn] = await tx
      .insert(schema.whatsappConnections)
      .values({ organizationId: orgId, instanceName: "nexo-dev" })
      .returning();
    const [cv] = await tx
      .insert(schema.conversations)
      .values({ organizationId: orgId, contactId: c?.id ?? "", connectionId: conn?.id ?? "" })
      .returning();
    contactId = c?.id ?? "";
    conversationId = cv?.id ?? "";
  });
});

describe("funil RA-15", () => {
  it("cria Atendimento Ana padrão, com card automático e as oito etapas", async () => {
    const stages = await withOrg(db, orgId, async (tx) => {
      const p = await seedPipelineRa15(tx, orgId);
      expect(p).toMatchObject({ name: "Atendimento Ana", isDefault: true, autoCreateDeals: true });
      return tx
        .select()
        .from(schema.stages)
        .where(eq(schema.stages.pipelineId, p.id))
        .orderBy(asc(schema.stages.order));
    });
    expect(stages.map((s) => s.key)).toEqual([
      "novo",
      "informado",
      "qualificado",
      "pre_reservado",
      "confirmado",
      "pos_atendimento",
      "no_show",
      "inativo",
    ]);
    expect(stages.filter((s) => s.isInitial).map((s) => s.key)).toEqual(["novo"]);
  });
});

describe("card automático", () => {
  it("cria o card na etapa inicial do padrão, uma vez por contato", async () => {
    await withOrg(db, orgId, async (tx) => {
      const p = await seedPipelineRa15(tx, orgId);
      const deal = await ensureAutoDeal(tx, orgId, contactId, conversationId);
      expect(deal).toMatchObject({
        pipelineId: p.id,
        contactId,
        conversationId,
        title: "Paciente",
        origin: "auto",
      });
      const [stage] = await tx
        .select()
        .from(schema.stages)
        .where(eq(schema.stages.id, deal?.stageId ?? ""));
      expect(stage?.key).toBe("novo");
      expect(await ensureAutoDeal(tx, orgId, contactId, conversationId)).toBeNull();
      const events = await tx
        .select()
        .from(schema.timelineEvents)
        .where(eq(schema.timelineEvents.type, "etapa"));
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ dealId: deal?.id, author: "system" });
      expect(events[0]?.data).toMatchObject({
        pipelineName: "Atendimento Ana",
        from: null,
        to: { name: "Novo" },
      });
    });
  });

  it("não cria nada sem funil padrão com card automático", async () => {
    await withOrg(db, orgId, async (tx) => {
      await createPipeline(tx, orgId, { name: "Vendas", isDefault: true });
      expect(await ensureAutoDeal(tx, orgId, contactId, conversationId)).toBeNull();
    });
  });
});

describe("funis só leitura", () => {
  it("além do limite: padrão e mais antigos editáveis, os mais novos só leitura", async () => {
    await withOrg(db, orgId, async (tx) => {
      const a = await createPipeline(tx, orgId, { name: "A" });
      const b = await createPipeline(tx, orgId, { name: "B" });
      const c = await createPipeline(tx, orgId, { name: "C" });
      const d = await createPipeline(tx, orgId, { name: "D", isDefault: true });
      expect(await readOnlyPipelineIds(tx, orgId, 2)).toEqual(new Set([b.id, c.id]));
      expect(await readOnlyPipelineIds(tx, orgId, null)).toEqual(new Set());
      expect([a.id, d.id].some((id) => id === undefined)).toBe(false);
    });
  });
});
