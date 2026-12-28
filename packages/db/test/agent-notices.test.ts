import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  claimDueAgentNotices,
  NOTICE_RENEW_AFTER_MS,
  NOTICE_RETRY_MAX_MS,
  queueAgentNotice,
  recordAgentNoticeResult,
} from "../src/agent-notices.ts";
import { createDb } from "../src/client.ts";
import * as schema from "../src/schema/index.ts";
import { withOrg, withSuperadmin } from "../src/with-org.ts";
import { TEST_DATABASE_URL, truncateAll } from "./setup.ts";

/**
 * Aviso ao n8n de que a equipe assumiu ou devolveu a conversa (entrega de 28/12/2026).
 * Um aviso por conversa: só o mais novo vale. Ele é gravado junto com o clique e entregue
 * depois, com novas tentativas, para não se perder com o Redis ou o n8n fora.
 */
const db = createDb(TEST_DATABASE_URL);
afterAll(() => db.$client.end());

const T0 = new Date("2026-12-28T12:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
const by = { id: "user-1", name: "Rafael" };

let orgId: string;
let agentId: string;
let conversationId: string;

async function seedOrg(webhook = true) {
  const id = randomUUID();
  await db
    .insert(schema.organization)
    .values({ id, name: "Org", slug: `s-${id.slice(0, 8)}`, createdAt: new Date() });
  return withOrg(db, id, async (tx) => {
    const [agent] = await tx
      .insert(schema.agents)
      .values({
        organizationId: id,
        name: "Ana",
        ...(webhook && {
          webhookUrl: "https://n8n.exemplo.com/webhook/nexo",
          webhookSecretEncrypted: "v1:cifrado",
        }),
      })
      .returning();
    const [contact] = await tx
      .insert(schema.contacts)
      .values({ organizationId: id, name: "Paciente", phone: "+5551900000001" })
      .returning();
    const [conn] = await tx
      .insert(schema.whatsappConnections)
      .values({ organizationId: id, instanceName: `nexo-${id.slice(0, 8)}` })
      .returning();
    const [cv] = await tx
      .insert(schema.conversations)
      .values({ organizationId: id, contactId: contact?.id ?? "", connectionId: conn?.id ?? "" })
      .returning();
    return { orgId: id, agentId: agent?.id ?? "", conversationId: cv?.id ?? "" };
  });
}

const queue = (
  action: "assumida" | "devolvida",
  now = T0,
  phone: string | null = "+5551900000001",
) =>
  withOrg(db, orgId, (tx) =>
    queueAgentNotice(tx, {
      organizationId: orgId,
      conversationId,
      agentId,
      action,
      phone,
      by,
      now,
    }),
  );

const row = async () =>
  (
    await withSuperadmin(db, (tx) =>
      tx
        .select()
        .from(schema.agentNotices)
        .where(eq(schema.agentNotices.conversationId, conversationId)),
    )
  )[0];

beforeEach(async () => {
  await truncateAll(db);
  ({ orgId, agentId, conversationId } = await seedOrg());
});

describe("gravar o aviso", () => {
  it("guarda um aviso por conversa: o mais novo troca o anterior e ganha event_id novo", async () => {
    const first = await queue("assumida");
    expect(first).toMatchObject({
      action: "assumida",
      status: "pendente",
      phone: "+5551900000001",
      requestedBy: "user-1",
      requestedByName: "Rafael",
      attempts: 0,
    });
    const second = await queue("devolvida", at(1000));
    expect(second.id).toBe(first.id);
    expect(second.eventId).not.toBe(first.eventId);
    expect(second).toMatchObject({ action: "devolvida", status: "pendente", attempts: 0 });
    const rows = await withSuperadmin(db, (tx) => tx.select().from(schema.agentNotices));
    expect(rows).toHaveLength(1);
  });

  it("contato sem telefone: fica sem_telefone e nunca é enviado", async () => {
    await queue("assumida", T0, null);
    expect((await row())?.status).toBe("sem_telefone");
    expect(await claimDueAgentNotices(db, { now: at(60_000) })).toEqual([]);
  });

  it("outra organização não enxerga o aviso", async () => {
    await queue("assumida");
    const other = await seedOrg();
    const seen = await withOrg(db, other.orgId, (tx) => tx.select().from(schema.agentNotices));
    expect(seen).toEqual([]);
  });
});

describe("entregar", () => {
  it("reserva o pendente com o webhook do agente e não entrega duas vezes ao mesmo tempo", async () => {
    await queue("assumida");
    const claimed = await claimDueAgentNotices(db, { now: at(10) });
    expect(claimed).toHaveLength(1);
    expect(claimed[0]).toMatchObject({
      conversationId,
      action: "assumida",
      attempts: 1,
      renewal: false,
      webhookUrl: "https://n8n.exemplo.com/webhook/nexo",
      webhookSecretEncrypted: "v1:cifrado",
    });
    expect((await row())?.status).toBe("enviando");
    expect(await claimDueAgentNotices(db, { now: at(20) })).toEqual([]);
  });

  it("entregue: assumida marca a renovação para 24 h depois; devolvida não renova", async () => {
    await queue("assumida");
    const [n] = await claimDueAgentNotices(db, { now: at(10) });
    await recordAgentNoticeResult(db, {
      id: n?.id ?? "",
      eventId: n?.eventId ?? "",
      ok: true,
      now: at(20),
    });
    expect(await row()).toMatchObject({
      status: "entregue",
      deliveredAt: at(20),
      renewAt: at(20 + NOTICE_RENEW_AFTER_MS),
      lastError: null,
    });

    await queue("devolvida", at(30));
    const [d] = await claimDueAgentNotices(db, { now: at(40) });
    await recordAgentNoticeResult(db, {
      id: d?.id ?? "",
      eventId: d?.eventId ?? "",
      ok: true,
      now: at(50),
    });
    expect(await row()).toMatchObject({ status: "entregue", action: "devolvida", renewAt: null });
  });

  it("falha: tenta de novo depois de 5 s, depois 10 s, e nunca espera mais de 5 min", async () => {
    await queue("assumida");
    let [n] = await claimDueAgentNotices(db, { now: at(0) });
    await recordAgentNoticeResult(db, {
      id: n?.id ?? "",
      eventId: n?.eventId ?? "",
      ok: false,
      error: "o n8n respondeu 503",
      now: at(0),
    });
    expect(await row()).toMatchObject({
      status: "falhou",
      lastError: "o n8n respondeu 503",
      nextAttemptAt: at(5000),
    });
    expect(await claimDueAgentNotices(db, { now: at(4999) })).toEqual([]);

    [n] = await claimDueAgentNotices(db, { now: at(5000) });
    expect(n?.attempts).toBe(2);
    await recordAgentNoticeResult(db, {
      id: n?.id ?? "",
      eventId: n?.eventId ?? "",
      ok: false,
      error: "sem resposta",
      now: at(5000),
    });
    expect((await row())?.nextAttemptAt).toEqual(at(15_000));

    await withSuperadmin(db, (tx) => tx.update(schema.agentNotices).set({ attempts: 40 }));
    [n] = await claimDueAgentNotices(db, { now: at(15_000) });
    await recordAgentNoticeResult(db, {
      id: n?.id ?? "",
      eventId: n?.eventId ?? "",
      ok: false,
      error: "sem resposta",
      now: at(15_000),
    });
    expect((await row())?.nextAttemptAt).toEqual(at(15_000 + NOTICE_RETRY_MAX_MS));
  });

  it("resultado de um aviso antigo não apaga o clique que veio depois", async () => {
    await queue("assumida");
    const [old] = await claimDueAgentNotices(db, { now: at(10) });
    const newer = await queue("devolvida", at(20));
    await recordAgentNoticeResult(db, {
      id: old?.id ?? "",
      eventId: old?.eventId ?? "",
      ok: true,
      now: at(30),
    });
    expect(await row()).toMatchObject({
      action: "devolvida",
      eventId: newer.eventId,
      status: "pendente",
      deliveredAt: null,
    });
  });

  it("renova o silêncio antes das 48 h da Ana: novo event_id, com o horário da renovação", async () => {
    await queue("assumida");
    const [n] = await claimDueAgentNotices(db, { now: at(10) });
    await recordAgentNoticeResult(db, {
      id: n?.id ?? "",
      eventId: n?.eventId ?? "",
      ok: true,
      now: at(20),
    });
    expect(await claimDueAgentNotices(db, { now: at(NOTICE_RENEW_AFTER_MS) })).toEqual([]);

    const [renewal] = await claimDueAgentNotices(db, { now: at(20 + NOTICE_RENEW_AFTER_MS) });
    expect(renewal).toMatchObject({ action: "assumida", renewal: true });
    expect(renewal?.eventId).not.toBe(n?.eventId);
    expect(renewal?.requestedAt).toEqual(at(20 + NOTICE_RENEW_AFTER_MS));
  });

  it("envio preso em 'enviando' por mais de 2 min volta a ser tentado", async () => {
    await queue("assumida");
    await claimDueAgentNotices(db, { now: at(0) });
    expect(await claimDueAgentNotices(db, { now: at(119_000) })).toEqual([]);
    const [again] = await claimDueAgentNotices(db, { now: at(121_000) });
    expect(again?.attempts).toBe(2);
  });

  it("agente sem webhook ou desativado: fica sem_ligacao e não é enviado", async () => {
    await queue("assumida");
    await withSuperadmin(db, (tx) =>
      tx.update(schema.agents).set({ active: false }).where(eq(schema.agents.id, agentId)),
    );
    expect(await claimDueAgentNotices(db, { now: at(10) })).toEqual([]);
    expect((await row())?.status).toBe("sem_ligacao");
  });
});
