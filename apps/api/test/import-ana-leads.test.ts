import * as schema from "@nexo/db";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { importLeads, parseCsv, prepareEvents } from "../scripts/import-ana-leads.ts";
import { generateApiKey } from "../src/lib/api-keys.ts";
import { createTestApp, seedOrganization, type TestContext } from "./helpers.ts";

let ctx: TestContext;
let orgId: string;
let key: string;

beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp({ withQueues: true });
  await ctx.queues?.agentEvents.obliterate({ force: true });
  orgId = (await seedOrganization(ctx.db, { plan: "profissional" })).id;
  const generated = generateApiKey();
  key = generated.plain;
  await schema.withOrg(ctx.db, orgId, async (tx) => {
    const pipeline = await schema.seedPipelineRa15(tx, orgId);
    const [agent] = await tx
      .insert(schema.agents)
      .values({ organizationId: orgId, name: "Ana", pipelineId: pipeline.id })
      .returning();
    await tx.insert(schema.apiKeys).values({
      organizationId: orgId,
      agentId: agent?.id ?? "",
      prefix: generated.prefix,
      hash: generated.hash,
    });
  });
});
afterAll(() => ctx.close());

/** fetch que entra direto no app de teste. */
const viaApp: typeof fetch = async (input, init) => {
  const res = await ctx.app.inject({
    method: "POST",
    url: new URL(String(input)).pathname,
    headers: init?.headers as Record<string, string>,
    payload: String(init?.body ?? ""),
  });
  return new Response(res.body, { status: res.statusCode });
};

const CSV = [
  "telefone,status_funil,atualizado_em,nome,procedimento,em_handoff",
  '5551900000003,confirmado,2026-11-20T10:00:00Z,"Lima, Carla",Botox,false',
  "5551900000001,qualificado,2026-10-15T09:00:00Z,Ana Paula,Preenchimento,sim",
  "5551900000002,novo,2026-11-01T12:00:00Z,Bruno,,",
  ",novo,2026-11-02T12:00:00Z,Sem telefone,,",
].join("\r\n");

describe("carga inicial da Ana", () => {
  it("lê CSV com aspas e vírgulas", () => {
    const rows = parseCsv(CSV);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ nome: "Lima, Carla", telefone: "5551900000003" });
  });

  it("ordena do mais antigo para o mais novo, cria event_id e recusa linha sem telefone", () => {
    const { events, rejected } = prepareEvents(parseCsv(CSV));
    expect(events.map((e) => e.nome)).toEqual(["Ana Paula", "Bruno", "Lima, Carla"]);
    expect(events[0]).toMatchObject({
      event_id: "carga-5551900000001-2026-10-15T09:00:00Z",
      em_handoff: true,
    });
    expect(events[1]?.procedimento).toBeUndefined();
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.line).toBe(4);
    expect(rejected[0]?.reason).toContain("telefone");
  });

  it("posta as 3 linhas válidas na ordem cronológica, com a data original", async () => {
    const result = await importLeads(parseCsv(CSV), {
      url: "http://crm.teste/",
      key,
      fetch: viaApp,
    });
    expect(result.sent).toBe(3);
    const rows = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .select()
        .from(schema.webhookEvents)
        .where(eq(schema.webhookEvents.source, "agent_api"))
        .orderBy(asc(schema.webhookEvents.receivedAt)),
    );
    expect(rows.map((r) => (r.payload as { atualizado_em: string }).atualizado_em)).toEqual([
      "2026-10-15T09:00:00Z",
      "2026-11-01T12:00:00Z",
      "2026-11-20T10:00:00Z",
    ]);
  });

  it("cadência padrão de 60 por minuto: espera 1 s entre um lead e o próximo (sobra metade do limite para a Ana)", async () => {
    const waits: number[] = [];
    const result = await importLeads(parseCsv(CSV), {
      url: "http://crm.teste",
      key,
      fetch: viaApp,
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    expect(result.sent).toBe(3);
    expect(waits).toEqual([1000, 1000]);
  });

  it("429 espera o Retry-After e reenvia o mesmo lead; nenhum vira recusado", async () => {
    const waits: number[] = [];
    let busy = true;
    const limited: typeof fetch = async (input, init) => {
      if (busy) {
        busy = false;
        return new Response('{"error":"rate_limited"}', {
          status: 429,
          headers: { "retry-after": "7" },
        });
      }
      return viaApp(input, init);
    };
    const result = await importLeads(parseCsv(CSV), {
      url: "http://crm.teste",
      key,
      fetch: limited,
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    expect(result.sent).toBe(3);
    expect(result.rejected.filter((r) => r.reason.includes("HTTP"))).toEqual([]);
    expect(waits).toEqual([7000, 1000, 1000]);
  });

  it("chave recusada interrompe a carga", async () => {
    await expect(
      importLeads(parseCsv(CSV), { url: "http://crm.teste", key: "nexo_errada", fetch: viaApp }),
    ).rejects.toThrow("401");
  });
});
