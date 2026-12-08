import { randomUUID } from "node:crypto";
import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { applyAgentLeadEvent } from "../src/agent/apply-lead-event.ts";
import { processEvolutionEvent } from "../src/evolution/process-event.ts";
import {
  failStuckSends,
  REQUEUE_WINDOW_MS,
  requeueEvent,
  requeueStuckEvents,
  type StuckEvent,
} from "../src/maintenance/sweep.ts";
import {
  fakePublisher,
  reloadConnection,
  reloadEvent,
  seedConnection,
  seedEvent,
  testDb,
} from "./helpers.ts";

const db: Db = testDb();
afterAll(() => db.$client.end());

const MINUTE = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms);

let orgId: string;
let connId: string;
let pub: ReturnType<typeof fakePublisher>;

beforeEach(async () => {
  const seeded = await seedConnection(db, "disconnected");
  orgId = seeded.orgId;
  connId = seeded.conn.id;
  pub = fakePublisher();
});

const connectionOpen = {
  event: "connection.update",
  instance: "nexo-dev",
  data: { instance: "nexo-dev", state: "open" },
};

async function setEvent(id: string, values: Partial<typeof schema.webhookEvents.$inferInsert>) {
  await schema.withOrg(db, orgId, (tx) =>
    tx.update(schema.webhookEvents).set(values).where(eq(schema.webhookEvents.id, id)),
  );
}

describe("varredura de eventos parados", () => {
  it("evento gravado sem job (ou com as tentativas esgotadas) volta para a fila certa e é processado", async () => {
    const stuck = await seedEvent(db, orgId, connId, connectionOpen);
    await setEvent(stuck.id, { receivedAt: ago(3 * MINUTE) });
    const recent = await seedEvent(db, orgId, connId, connectionOpen);
    await setEvent(recent.id, { receivedAt: ago(30_000) });
    const done = await seedEvent(db, orgId, connId, connectionOpen);
    await setEvent(done.id, { receivedAt: ago(10 * MINUTE), processedAt: ago(9 * MINUTE) });
    const failed = await seedEvent(db, orgId, connId, connectionOpen);
    await setEvent(failed.id, { receivedAt: ago(10 * MINUTE), error: "boom" });
    const [agentEvent] = await schema.withOrg(db, orgId, (tx) =>
      tx
        .insert(schema.webhookEvents)
        .values({
          organizationId: orgId,
          source: "agent_api",
          agentId: randomUUID(),
          event: "lead.upsert",
          payload: {},
          receivedAt: ago(5 * MINUTE),
        })
        .returning(),
    );

    const enqueued: StuckEvent[] = [];
    const count = await requeueStuckEvents({
      db,
      enqueue: async (event) => {
        enqueued.push(event);
        return true;
      },
    });

    expect(count).toBe(2);
    expect(enqueued).toEqual([
      { id: agentEvent?.id, source: "agent_api" },
      { id: stuck.id, source: "evolution" },
    ]);

    // O que a fila faz com o job devolvido: processa normalmente.
    await processEvolutionEvent({ db, publish: pub.publish }, stuck.id);
    expect((await reloadEvent(db, stuck.id))?.processedAt).toBeInstanceOf(Date);
    expect((await reloadConnection(db, connId))?.status).toBe("connected");
  });

  it("fila e varredura podem entregar o mesmo evento duas vezes: o já processado não roda de novo", async () => {
    const ev = await seedEvent(db, orgId, connId, {
      event: "messages.upsert",
      instance: "nexo-dev",
      data: {},
    });
    let runs = 0;
    const handler = async () => {
      runs += 1;
    };
    const deps = { db, publish: pub.publish, handlers: { "messages.upsert": handler } };
    await processEvolutionEvent(deps, ev.id);
    await processEvolutionEvent(deps, ev.id);
    expect(runs).toBe(1);
    expect((await reloadEvent(db, ev.id))?.attempts).toBe(1);

    const [agentEvent] = await schema.withOrg(db, orgId, (tx) =>
      tx
        .insert(schema.webhookEvents)
        .values({
          organizationId: orgId,
          source: "agent_api",
          agentId: randomUUID(),
          event: "lead.upsert",
          payload: {},
          processedAt: ago(MINUTE),
          attempts: 1,
        })
        .returning(),
    );
    await applyAgentLeadEvent({ db, publish: pub.publish }, agentEvent?.id ?? "");
    const after = await reloadEvent(db, agentEvent?.id ?? "");
    expect(after).toMatchObject({ attempts: 1, error: null });
  });
});

describe("requeueEvent", () => {
  function fakeQueue(states: Record<string, string>) {
    const added: { data: unknown; jobId?: string }[] = [];
    return {
      added,
      getJob: async (id: string) =>
        states[id] ? { getState: async () => states[id] as string } : undefined,
      add: async (_name: string, data: { eventId: string }, opts?: { jobId?: string }) => {
        added.push({ data, jobId: opts?.jobId });
      },
    };
  }
  const now = 10 * REQUEUE_WINDOW_MS + 123;

  it("job original ainda na fila (esperando, ativo, adiado): não duplica", async () => {
    for (const state of ["waiting", "active", "delayed", "prioritized"]) {
      const q = fakeQueue({ e1: state });
      expect(await requeueEvent(q, "e1", now)).toBe(false);
      expect(q.added).toEqual([]);
    }
  });

  it("sem job ou com job que esgotou as tentativas: enfileira com jobId novo", async () => {
    const cases: Record<string, string>[] = [{}, { e1: "failed" }, { e1: "completed" }];
    for (const states of cases) {
      const q = fakeQueue(states);
      expect(await requeueEvent(q, "e1", now)).toBe(true);
      expect(q.added).toEqual([{ data: { eventId: "e1" }, jobId: "e1-s10" }]);
    }
  });

  it("devolvido na janela anterior e ainda esperando: não duplica", async () => {
    const q = fakeQueue({ e1: "failed", "e1-s9": "waiting" });
    expect(await requeueEvent(q, "e1", now)).toBe(false);
    expect(q.added).toEqual([]);
  });
});

describe("envios presos em 'enviando'", () => {
  it("parado há mais de 2 min vira 'falhou' com motivo e avisa a tela; o recente fica", async () => {
    const [contact] = await schema.withOrg(db, orgId, (tx) =>
      tx
        .insert(schema.contacts)
        .values({ organizationId: orgId, name: "Maria", phone: "+5551900000001" })
        .returning(),
    );
    const [conversation] = await schema.withOrg(db, orgId, (tx) =>
      tx
        .insert(schema.conversations)
        .values({ organizationId: orgId, connectionId: connId, contactId: contact?.id ?? "" })
        .returning(),
    );
    const conversationId = conversation?.id ?? "";
    const insert = (status: schema.MessageStatus, updatedAt: Date) =>
      schema
        .withOrg(db, orgId, (tx) =>
          tx
            .insert(schema.messages)
            .values({
              organizationId: orgId,
              conversationId,
              connectionId: connId,
              direction: "out",
              author: "user:u1",
              type: "text",
              text: "Oi",
              status,
              sentAt: updatedAt,
              createdAt: updatedAt,
              updatedAt,
            })
            .returning(),
        )
        .then((rows) => rows[0]?.id ?? "");
    const stuck = await insert("enviando", ago(3 * MINUTE));
    const recent = await insert("enviando", ago(30_000));
    const sent = await insert("enviada", ago(10 * MINUTE));

    expect(await failStuckSends({ db, publish: pub.publish })).toBe(1);

    const rows = await schema.withSuperadmin(db, (tx) => tx.select().from(schema.messages));
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId[stuck]).toMatchObject({
      status: "falhou",
      error: "O envio não terminou (o servidor reiniciou); tente de novo",
    });
    expect(byId[recent]?.status).toBe("enviando");
    expect(byId[sent]?.status).toBe("enviada");
    expect(pub.published).toEqual([
      {
        orgId,
        event: { type: "message.updated", conversationId, messageId: stuck, status: "falhou" },
      },
    ]);
  });
});
