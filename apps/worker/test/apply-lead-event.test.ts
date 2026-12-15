import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { applyAgentLeadEvent } from "../src/agent/apply-lead-event.ts";
import {
  fakePublisher,
  flakyDb,
  pgError,
  seedConnection,
  testDb,
  waitForLockWait,
} from "./helpers.ts";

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
/** Grava o evento como a API grava (sem aplicar). */
async function insertEvent(overrides: Record<string, unknown> = {}) {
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
  if (!row) throw new Error("sem evento");
  return row;
}

const reloadEvent = async (id: string) =>
  (
    await all((tx) => tx.select().from(schema.webhookEvents).where(eq(schema.webhookEvents.id, id)))
  )[0];

async function send(overrides: Record<string, unknown> = {}) {
  const row = await insertEvent(overrides);
  await applyAgentLeadEvent({ db, publish: pub.publish }, row.id);
  return reloadEvent(row.id);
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

  it("evento diferente com o mesmo atualizado_em do anterior → aplicado (o handoff não se perde)", async () => {
    const at = "2026-12-07T18:00:00Z";
    await send({ event_id: "mesmo-horario-1", atualizado_em: at });
    const second = await send({
      event_id: "mesmo-horario-2",
      atualizado_em: at,
      em_handoff: true,
      handoff: { tipo: "humano", motivo: "quer falar com alguém", destino: "Recepção" },
    });
    expect(second?.error).toBeNull();
    const [deal] = await deals();
    expect(deal?.handoff).toMatchObject({ ativo: true, destino: "Recepção" });
    expect(deal?.lastAgentEventId).toBe("mesmo-horario-2");
    expect(await timeline("handoff")).toHaveLength(1);
  });

  it("o mesmo evento reenviado com o mesmo atualizado_em → aplicado uma vez só", async () => {
    const at = "2026-12-07T18:00:00Z";
    await send({ event_id: "reenviado", atualizado_em: at });
    await send({ event_id: "reenviado", atualizado_em: at, status_funil: "confirmado" });
    const [deal] = await deals();
    expect(await stageKeyOf(deal?.stageId ?? "")).toBe("qualificado");
    expect(await timeline("etapa")).toHaveLength(1);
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
    // A tela toca o som do handoff com este evento.
    const started = () => pub.published.filter((p) => p.event.type === "handoff.started");
    expect(started()).toEqual([
      {
        orgId,
        event: { type: "handoff.started", contactId: deal?.contactId, conversationId: conv?.id },
      },
    ]);
    await send({
      em_handoff: true,
      handoff: { tipo: "humano", motivo: "de novo", destino: "Recepção" },
    });
    expect(started()).toHaveLength(1);

    await send({ em_handoff: false });
    const [after] = await deals();
    expect(after?.handoff).toBeNull();
    const [conv2] = await all((tx) => tx.select().from(schema.conversations));
    expect(conv2?.aiHandling).toBe(true);
    expect(await timeline("handoff")).toHaveLength(1);
  });

  it("conversa assumida pela equipe: evento da Ana não devolve o atendimento para ela", async () => {
    await schema.withOrg(db, orgId, async (tx) => {
      const [contact] = await tx
        .insert(schema.contacts)
        .values({ organizationId: orgId, name: "Joana Lima", phone: "+5551996233390" })
        .returning();
      await tx.insert(schema.conversations).values({
        organizationId: orgId,
        contactId: contact?.id ?? "",
        connectionId: connId,
        aiHandling: false,
        aiPaused: true,
      });
    });
    const ev = await send({ status_funil: "qualificado", em_handoff: false });
    expect(ev?.error).toBeNull();
    const [conv] = await all((tx) => tx.select().from(schema.conversations));
    expect(conv).toMatchObject({ aiHandling: false, aiPaused: true });
    const [deal] = await deals();
    expect(await stageKeyOf(deal?.stageId ?? "")).toBe("qualificado");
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

describe("corridas e falhas passageiras", () => {
  it("contato criado ao mesmo tempo pela fila da Evolution: o evento usa o mesmo contato", async () => {
    const ev = await insertEvent();
    let applying: Promise<void> | undefined;
    try {
      // Outra transação (a fila da Evolution) grava o mesmo telefone e ainda não confirmou.
      await schema.withOrg(db, orgId, async (tx) => {
        await tx.insert(schema.contacts).values({
          organizationId: orgId,
          name: "Joana (WhatsApp)",
          phone: "+5551996233390",
          origin: "whatsapp",
        });
        applying = applyAgentLeadEvent({ db, publish: pub.publish }, ev.id);
        await waitForLockWait(db);
      });
    } finally {
      await applying;
    }

    const after = await reloadEvent(ev.id);
    expect(after?.error).toBeNull();
    expect(after?.processedAt).toBeInstanceOf(Date);
    const contacts = await all((tx) => tx.select().from(schema.contacts));
    expect(contacts).toHaveLength(1);
    const [deal] = await deals();
    expect(deal?.contactId).toBe(contacts[0]?.id);
  });

  it("falha passageira do banco grava o erro e relança para a fila; a nova tentativa limpa o erro", async () => {
    const ev = await insertEvent();
    // 1ª transação lê o evento; a 2ª (aplicar) cai com deadlock.
    const flaky = flakyDb(db, 2, pgError("40P01", "deadlock detected"));

    await expect(applyAgentLeadEvent({ db: flaky, publish: pub.publish }, ev.id)).rejects.toThrow();
    const failed = await reloadEvent(ev.id);
    expect(failed?.error).toBeTruthy();
    expect(failed?.processedAt).toBeNull();
    expect(await deals()).toHaveLength(0);

    await applyAgentLeadEvent({ db, publish: pub.publish }, ev.id);
    const retried = await reloadEvent(ev.id);
    expect(retried?.error).toBeNull();
    expect(retried?.processedAt).toBeInstanceOf(Date);
    expect(await deals()).toHaveLength(1);
    const [agent] = await all((tx) => tx.select().from(schema.agents));
    expect(agent?.lastError).toBeNull();
  });

  it("erro de regra de negócio continua gravado sem relançar", async () => {
    const ev = await insertEvent({ status_funil: "desconhecido" });
    await expect(applyAgentLeadEvent({ db, publish: pub.publish }, ev.id)).resolves.toBeUndefined();
    expect((await reloadEvent(ev.id))?.error).toBe("status sem etapa mapeada: desconhecido");
  });
});
