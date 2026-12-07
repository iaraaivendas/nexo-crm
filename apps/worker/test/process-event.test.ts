import type { Db } from "@nexo/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { processEvolutionEvent } from "../src/evolution/process-event.ts";
import {
  fakePublisher,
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
