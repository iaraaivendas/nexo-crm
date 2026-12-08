import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import { EvolutionError } from "@nexo/evolution";
import { afterAll, describe, expect, it } from "vitest";
import { checkConnectionStates } from "../src/maintenance/connection-state.ts";
import { fakePublisher, reloadConnection, seedConnection, testDb } from "./helpers.ts";

const db: Db = testDb();
afterAll(() => db.$client.end());

type State = "open" | "close" | "connecting";

/** Evolution falsa: só o estado da instância (ou o erro que ela devolve). */
function fakeEvolution(answer: State | Error) {
  const asked: string[] = [];
  return {
    asked,
    getConnectionState: async (instance: string): Promise<State> => {
      asked.push(instance);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}

describe("conferência do estado das conexões na Evolution", () => {
  it("conectada no CRM, fechada na Evolution (evento perdido): vira desconectada e avisa a tela", async () => {
    const { orgId, conn } = await seedConnection(db, "connected");
    const evolution = fakeEvolution("close");
    const pub = fakePublisher();

    expect(await checkConnectionStates({ db, evolution, publish: pub.publish })).toBe(1);

    expect(evolution.asked).toEqual(["nexo-dev"]);
    expect((await reloadConnection(db, conn.id))?.status).toBe("disconnected");
    expect(pub.published).toEqual([
      {
        orgId,
        event: { type: "connection.updated", connectionId: conn.id, state: "disconnected" },
      },
    ]);
  });

  it("desconectada no CRM, aberta na Evolution: volta a conectada", async () => {
    const { conn } = await seedConnection(db, "disconnected");
    const pub = fakePublisher();
    await checkConnectionStates({ db, evolution: fakeEvolution("open"), publish: pub.publish });
    expect((await reloadConnection(db, conn.id))?.status).toBe("connected");
    expect(pub.published).toHaveLength(1);
  });

  it("mesmo estado: nada muda e nada é publicado", async () => {
    const { conn } = await seedConnection(db, "connected");
    const pub = fakePublisher();
    expect(
      await checkConnectionStates({ db, evolution: fakeEvolution("open"), publish: pub.publish }),
    ).toBe(0);
    expect((await reloadConnection(db, conn.id))?.status).toBe("connected");
    expect(pub.published).toEqual([]);
  });

  it("Evolution fora do ar: não mexe no estado", async () => {
    const { conn } = await seedConnection(db, "connected");
    const pub = fakePublisher();
    const down = fakeEvolution(new TypeError("fetch failed"));
    await checkConnectionStates({ db, evolution: down, publish: pub.publish });
    expect((await reloadConnection(db, conn.id))?.status).toBe("connected");
    expect(pub.published).toEqual([]);
  });

  it("instância que não existe mais na Evolution (404): desconectada", async () => {
    const { conn } = await seedConnection(db, "connected");
    const gone = fakeEvolution(new EvolutionError(404, { error: "not found" }));
    await checkConnectionStates({ db, evolution: gone, publish: fakePublisher().publish });
    expect((await reloadConnection(db, conn.id))?.status).toBe("disconnected");
  });

  it("não mexe no último evento recebido (a tela Saúde usa para ver instância calada)", async () => {
    const { conn } = await seedConnection(db, "connected");
    const before = (await reloadConnection(db, conn.id))?.lastEventAt ?? null;
    await checkConnectionStates({
      db,
      evolution: fakeEvolution("close"),
      publish: fakePublisher().publish,
    });
    const after = await schema.withSuperadmin(db, (tx) =>
      tx.select().from(schema.whatsappConnections),
    );
    expect(after[0]?.lastEventAt ?? null).toEqual(before);
  });
});
