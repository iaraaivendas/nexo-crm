import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { applyAgentLeadEvent } from "../src/agent/apply-lead-event.ts";
import { fakePublisher, seedConnection, testDb } from "./helpers.ts";

const db: Db = testDb();
afterAll(() => db.$client.end());

let orgId: string;
let connId: string;
let agentId: string;
let pipelineId: string;
let pub: ReturnType<typeof fakePublisher>;

const all = <T>(fn: (tx: schema.Tx) => Promise<T>) => schema.withSuperadmin(db, fn);

beforeEach(async () => {
  const seeded = await seedConnection(db, "connected");
  orgId = seeded.orgId;
  connId = seeded.conn.id;
  pub = fakePublisher();
  await schema.withOrg(db, orgId, async (tx) => {
    const pipeline = await schema.seedPipelineRa15(tx, orgId);
    pipelineId = pipeline.id;
    const [agent] = await tx
      .insert(schema.agents)
      .values({
        organizationId: orgId,
        name: "Ana",
        pipelineId,
        stageMap: {
          novo: "novo",
          qualificado: "qualificado",
          pre_reservado: "pre_reservado",
          confirmado: "confirmado",
          pos_atendimento: "pos_atendimento",
        },
        fieldMap: { procedimento: "procedimento" },
      })
      .returning();
    agentId = agent?.id ?? "";
  });
});

let seq = 0;
async function send(overrides: Record<string, unknown> = {}) {
  seq += 1;
  const payload = {
    event_id: `exec-${seq}`,
    telefone: "5551996233390",
    status_funil: "qualificado",
    atualizado_em: new Date(Date.UTC(2026, 11, 7, 15, seq)).toISOString(),
    nome: "Joana Lima",
    procedimento: "Botox",
    temperatura: "quente",
    em_handoff: false,
    ...overrides,
  };
  const [row] = await schema.withOrg(db, orgId, (tx) =>
    tx
      .insert(schema.webhookEvents)
      .values({
        organizationId: orgId,
        source: "agent_api",
        agentId,
        event: "lead.upsert",
        payload,
      })
      .returning(),
  );
  await applyAgentLeadEvent({ db, publish: pub.publish }, row?.id ?? "");
  const [after] = await all((tx) =>
    tx
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.id, row?.id ?? "")),
  );
  return after;
}

const deals = () => all((tx) => tx.select().from(schema.deals));
const stageKeyOf = async (stageId: string) =>
  (await all((tx) => tx.select().from(schema.stages).where(eq(schema.stages.id, stageId))))[0]?.key;
const timeline = (type: schema.TimelineType) =>
  all((tx) => tx.select().from(schema.timelineEvents).where(eq(schema.timelineEvents.type, type)));

describe("evento de lead da Ana", () => {
  it("evento novo cria contato e card em qualificado", async () => {
    const ev = await send();
    expect(ev).toMatchObject({ error: null });
    expect(ev?.processedAt).not.toBeNull();

    const contacts = await all((tx) => tx.select().from(schema.contacts));
    expect(contacts).toMatchObject([
      { name: "Joana Lima", phone: "+5551996233390", origin: "agent" },
    ]);
    const [deal] = await deals();
    expect(deal).toMatchObject({
      pipelineId,
      origin: "agent",
      title: "Joana Lima",
      fields: { procedimento: "Botox", temperatura: "quente", status_funil: "qualificado" },
      handoff: null,
      lastAgentEventId: ev?.payload && (ev.payload as { event_id: string }).event_id,
    });
    expect(await stageKeyOf(deal?.stageId ?? "")).toBe("qualificado");
    const [etapa] = await timeline("etapa");
    expect(etapa).toMatchObject({ author: `agent:${agentId}` });
    expect(etapa?.data).toMatchObject({
      to: { name: "Qualificado" },
      note: "Ana moveu para Qualificado",
    });
    const [agent] = await all((tx) => tx.select().from(schema.agents));
    expect(agent?.lastEventAt).not.toBeNull();
    expect(pub.published.map((p) => p.event.type)).toContain("deal.moved");
  });

  it("mesmo event_id duas vezes → uma só mudança", async () => {
    await send({ event_id: "repetido" });
    await send({ event_id: "repetido", status_funil: "confirmado" });
    const [deal] = await deals();
    expect(await stageKeyOf(deal?.stageId ?? "")).toBe("qualificado");
    expect(await timeline("etapa")).toHaveLength(1);
  });

  it("evento com atualizado_em anterior → ignorado, sem regredir", async () => {
    await send({ status_funil: "confirmado", atualizado_em: "2026-12-07T18:00:00Z" });
    const old = await send({ status_funil: "novo", atualizado_em: "2026-12-07T17:00:00Z" });
    expect(old?.error).toBeNull();
    const [deal] = await deals();
    expect(await stageKeyOf(deal?.stageId ?? "")).toBe("confirmado");
  });

  it("handoff liga o selo, grava a linha do tempo e tira a IA; o evento seguinte sem handoff tira o selo", async () => {
    await schema.withOrg(db, orgId, async (tx) => {
      const [contact] = await tx
        .insert(schema.contacts)
        .values({ organizationId: orgId, name: "Joana Lima", phone: "+5551996233390" })
        .returning();
      await tx.insert(schema.conversations).values({
        organizationId: orgId,
        contactId: contact?.id ?? "",
        connectionId: connId,
        aiHandling: true,
      });
    });
    await send({
      em_handoff: true,
      handoff: { tipo: "humano", motivo: "pediu preço", destino: "Recepção" },
      pre_reserva: "2026-12-10T14:00",
    });
    const [deal] = await deals();
    expect(deal?.handoff).toMatchObject({
      ativo: true,
      tipo: "humano",
      motivo: "pediu preço",
      destino: "Recepção",
    });
    expect(deal?.fields.pre_reserva).toBe("2026-12-10T14:00");
    const [handoff] = await timeline("handoff");
    expect(handoff?.data).toEqual({
      active: true,
      to: "Recepção",
      reason: "pediu preço",
      preReserva: "2026-12-10T14:00",
    });
    const [conv] = await all((tx) => tx.select().from(schema.conversations));
    expect(conv?.aiHandling).toBe(false);
    expect(deal?.conversationId).toBe(conv?.id);

    await send({ em_handoff: false });
    const [after] = await deals();
    expect(after?.handoff).toBeNull();
    const [conv2] = await all((tx) => tx.select().from(schema.conversations));
    expect(conv2?.aiHandling).toBe(true);
    expect(await timeline("handoff")).toHaveLength(1);
  });

  it("status sem etapa mapeada ou telefone inválido → erro gravado e card intacto", async () => {
    await send();
    const unknown = await send({ status_funil: "agendado" });
    expect(unknown?.error).toBe("status sem etapa mapeada: agendado");
    expect(unknown?.processedAt).toBeNull();
    const [agent] = await all((tx) => tx.select().from(schema.agents));
    expect(agent?.lastError).toBe("status sem etapa mapeada: agendado");
    const [deal] = await deals();
    expect(await stageKeyOf(deal?.stageId ?? "")).toBe("qualificado");

    const bad = await send({ telefone: "abc" });
    expect(bad?.error).toBe("telefone inválido");
  });

  it("movimento manual seguido de evento mais novo → prevalece o evento", async () => {
    await send({ atualizado_em: "2026-12-07T15:00:00Z" });
    const [deal] = await deals();
    const [novo] = await all((tx) =>
      tx
        .select()
        .from(schema.stages)
        .where(and(eq(schema.stages.pipelineId, pipelineId), eq(schema.stages.key, "novo"))),
    );
    await schema.withOrg(db, orgId, (tx) =>
      tx
        .update(schema.deals)
        .set({ stageId: novo?.id })
        .where(eq(schema.deals.id, deal?.id ?? "")),
    );
    await send({ status_funil: "pre_reservado", atualizado_em: "2026-12-07T16:00:00Z" });
    const [after] = await deals();
    expect(await stageKeyOf(after?.stageId ?? "")).toBe("pre_reservado");
  });
});

describe("carga inicial", () => {
  it("contato e card novos entram com a data do evento, não com a de hoje", async () => {
    await send({ atualizado_em: "2026-10-15T09:00:00Z" });
    const [contact] = await all((tx) => tx.select().from(schema.contacts));
    const [deal] = await deals();
    expect(contact?.createdAt.toISOString()).toBe("2026-10-15T09:00:00.000Z");
    expect(deal?.createdAt.toISOString()).toBe("2026-10-15T09:00:00.000Z");
  });
});
