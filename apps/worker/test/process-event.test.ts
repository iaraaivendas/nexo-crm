import type { Db } from "@nexo/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { processEvolutionEvent } from "../src/evolution/process-event.ts";
import {
  fakePublisher,
  pgError,
  reloadConnection,
  reloadEvent,
  seedConnection,
  seedEvent,
  testDb,
} from "./helpers.ts";

let db: Db;
beforeEach(() => {
  db ??= testDb();
});
afterAll(() => db.$client.end());

const connectionUpdate = (state: string) => ({
  event: "connection.update",
  instance: "nexo-dev",
  data: {
    instance: "nexo-dev",
    state,
    wuid: "5551900000099@s.whatsapp.net",
    profileName: "Clínica",
  },
});

describe("processEvolutionEvent", () => {
  it("CONNECTION_UPDATE open → conectado, lastEventAt, publica connection.updated e marca processado", async () => {
    const { orgId, conn } = await seedConnection(db);
    const ev = await seedEvent(db, orgId, conn.id, connectionUpdate("open"));
    const pub = fakePublisher();

    await processEvolutionEvent({ db, publish: pub.publish, handlers: {} }, ev.id);

    const c = await reloadConnection(db, conn.id);
    expect(c).toMatchObject({
      status: "connected",
      phone: "+5551900000099",
      profileName: "Clínica",
    });
    expect(c?.lastEventAt).toBeInstanceOf(Date);
    expect(pub.published).toEqual([
      { orgId, event: { type: "connection.updated", connectionId: conn.id, state: "connected" } },
    ]);
    const e = await reloadEvent(db, ev.id);
    expect(e?.processedAt).toBeInstanceOf(Date);
    expect(e?.error).toBeNull();
    expect(e?.attempts).toBe(1);
  });

  it("evento com nome em maiúsculas (CONNECTION_UPDATE) também é tratado", async () => {
    const { orgId, conn } = await seedConnection(db, "connected");
    const ev = await seedEvent(db, orgId, conn.id, {
      ...connectionUpdate("close"),
      event: "CONNECTION_UPDATE",
    });
    await processEvolutionEvent({ db, publish: fakePublisher().publish, handlers: {} }, ev.id);
    expect((await reloadConnection(db, conn.id))?.status).toBe("disconnected");
  });

  it("handler que lança grava o erro e não relança", async () => {
    const { orgId, conn } = await seedConnection(db);
    const ev = await seedEvent(db, orgId, conn.id, {
      event: "messages.upsert",
      instance: "nexo-dev",
      data: {},
    });
    const boom = async () => {
      throw new Error("falhou de propósito");
    };

    await expect(
      processEvolutionEvent(
        { db, publish: fakePublisher().publish, handlers: { "messages.upsert": boom } },
        ev.id,
      ),
    ).resolves.toBeUndefined();

    const e = await reloadEvent(db, ev.id);
    expect(e?.error).toContain("falhou de propósito");
    expect(e?.processedAt).toBeNull();
    // Qualquer evento da instância conta como "último evento".
    expect((await reloadConnection(db, conn.id))?.lastEventAt).toBeInstanceOf(Date);
  });

  it("erro passageiro do banco grava o erro e relança para a fila; a nova tentativa limpa o erro", async () => {
    const { orgId, conn } = await seedConnection(db);
    const ev = await seedEvent(db, orgId, conn.id, {
      event: "messages.upsert",
      instance: "nexo-dev",
      data: {},
    });
    const deadlock = async () => {
      throw pgError("40P01", "deadlock detected");
    };

    await expect(
      processEvolutionEvent(
        { db, publish: fakePublisher().publish, handlers: { "messages.upsert": deadlock } },
        ev.id,
      ),
    ).rejects.toThrow();
    const failed = await reloadEvent(db, ev.id);
    expect(failed?.error).toBeTruthy();
    expect(failed?.processedAt).toBeNull();

    const ok = async () => {};
    await processEvolutionEvent(
      { db, publish: fakePublisher().publish, handlers: { "messages.upsert": ok } },
      ev.id,
    );
    const retried = await reloadEvent(db, ev.id);
    expect(retried?.error).toBeNull();
    expect(retried?.processedAt).toBeInstanceOf(Date);
    expect(retried?.attempts).toBe(2);
  });

  it("evento sem handler é marcado processado", async () => {
    const { orgId, conn } = await seedConnection(db);
    const ev = await seedEvent(db, orgId, conn.id, {
      event: "presence.update",
      instance: "nexo-dev",
      data: {},
    });
    await processEvolutionEvent({ db, publish: fakePublisher().publish, handlers: {} }, ev.id);
    expect((await reloadEvent(db, ev.id))?.processedAt).toBeInstanceOf(Date);
  });
});
