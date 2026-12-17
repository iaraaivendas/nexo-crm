import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import { createCipher, DEV_ENCRYPTION_KEY } from "@nexo/db";
import { EvolutionError } from "@nexo/evolution";
import { UazapiError, type UazapiStatus } from "@nexo/uazapi";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { checkConnectionStates } from "../src/maintenance/connection-state.ts";
import { fakePublisher, reloadConnection, seedConnection, testDb } from "./helpers.ts";

const db: Db = testDb();
afterAll(() => db.$client.end());
afterEach(() => vi.restoreAllMocks());

const cipher = createCipher(DEV_ENCRYPTION_KEY);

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

/** Só o necessário para a conferência da Evolution: sem Uazapi e sem URL de aviso. */
function evolutionDeps(evolution: ReturnType<typeof fakeEvolution>, publish = fakePublisher()) {
  return {
    pub: publish,
    deps: {
      db,
      publish: publish.publish,
      cipher,
      evolution,
      uazapi: null,
      webhookUrl: () => null,
    },
  };
}

describe("conferência do estado das conexões na Evolution", () => {
  it("conectada no CRM, fechada na Evolution (evento perdido): vira desconectada e avisa a tela", async () => {
    const { orgId, conn } = await seedConnection(db, "connected");
    const evolution = fakeEvolution("close");
    const { pub, deps } = evolutionDeps(evolution);

    expect(await checkConnectionStates(deps)).toBe(1);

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
    const { pub, deps } = evolutionDeps(fakeEvolution("open"));
    await checkConnectionStates(deps);
    expect((await reloadConnection(db, conn.id))?.status).toBe("connected");
    expect(pub.published).toHaveLength(1);
  });

  it("mesmo estado: nada muda e nada é publicado", async () => {
    const { conn } = await seedConnection(db, "connected");
    const { pub, deps } = evolutionDeps(fakeEvolution("open"));
    expect(await checkConnectionStates(deps)).toBe(0);
    expect((await reloadConnection(db, conn.id))?.status).toBe("connected");
    expect(pub.published).toEqual([]);
  });

  it("Evolution fora do ar: não mexe no estado", async () => {
    const { conn } = await seedConnection(db, "connected");
    const { pub, deps } = evolutionDeps(fakeEvolution(new TypeError("fetch failed")));
    await checkConnectionStates(deps);
    expect((await reloadConnection(db, conn.id))?.status).toBe("connected");
    expect(pub.published).toEqual([]);
  });

  it("instância que não existe mais na Evolution (404): desconectada", async () => {
    const { conn } = await seedConnection(db, "connected");
    const { deps } = evolutionDeps(fakeEvolution(new EvolutionError(404, { error: "not found" })));
    await checkConnectionStates(deps);
    expect((await reloadConnection(db, conn.id))?.status).toBe("disconnected");
  });

  it("não mexe no último evento recebido (a tela Saúde usa para ver instância calada)", async () => {
    const { conn } = await seedConnection(db, "connected");
    const before = (await reloadConnection(db, conn.id))?.lastEventAt ?? null;
    await checkConnectionStates(evolutionDeps(fakeEvolution("close")).deps);
    const after = await schema.withSuperadmin(db, (tx) =>
      tx.select().from(schema.whatsappConnections),
    );
    expect(after[0]?.lastEventAt ?? null).toEqual(before);
  });

  it("sem Evolution configurada, conexão da Evolution fica como está", async () => {
    const { conn } = await seedConnection(db, "connected");
    const pub = fakePublisher();
    const changed = await checkConnectionStates({
      db,
      publish: pub.publish,
      cipher,
      evolution: null,
      uazapi: null,
      webhookUrl: () => null,
    });
    expect(changed).toBe(0);
    expect((await reloadConnection(db, conn.id))?.status).toBe("connected");
  });
});

// ---------------------------------------------------------------------------------------------
// Uazapi e Meta
// ---------------------------------------------------------------------------------------------

const TOKEN = "TOKEN-SECRETO-DA-INSTANCIA";
const SECRET = "SEGREDO-DO-WEBHOOK-DA-CONEXAO";
const BASE = "https://crm.exemplo.com";
const webhookUrl = (id: string, secret: string) => `${BASE}/webhooks/uazapi/${id}/${secret}`;

const idle: UazapiStatus = {
  state: "disconnected",
  connected: false,
  phone: null,
  profileName: null,
  qrcode: null,
  paircode: null,
};

/** Uazapi falsa: o status e o webhook que ela devolve (ou o erro), e o que o worker pediu. */
function fakeUazapi(opts: {
  state?: UazapiStatus["state"];
  statusError?: unknown;
  webhook?: { enabled: boolean; url: string | null };
  webhookError?: unknown;
  setWebhookError?: unknown;
}) {
  const calls: string[] = [];
  const set: { token: string; url: string }[] = [];
  return {
    calls,
    set,
    getStatus: async (token: string): Promise<UazapiStatus> => {
      calls.push(`getStatus:${token}`);
      if (opts.statusError) throw opts.statusError;
      return { ...idle, state: opts.state ?? "connected" };
    },
    getWebhook: async (token: string) => {
      calls.push(`getWebhook:${token}`);
      if (opts.webhookError) throw opts.webhookError;
      return opts.webhook ?? { enabled: true, url: null };
    },
    setWebhook: async (token: string, url: string) => {
      calls.push(`setWebhook:${token}`);
      if (opts.setWebhookError) throw opts.setWebhookError;
      set.push({ token, url });
    },
  };
}

/** Conexão Uazapi com o token e o segredo do aviso cifrados, como a API grava. */
async function seedUazapi(status: schema.ConnectionStatus, provider: schema.WhatsappProvider) {
  const { orgId, conn } = await seedConnection(db, status);
  const t = schema.whatsappConnections;
  await schema.withOrg(db, orgId, (tx) =>
    tx
      .update(t)
      .set({
        provider,
        credentialsEncrypted: cipher.encrypt(TOKEN),
        webhookSecretEncrypted: cipher.encrypt(SECRET),
      })
      .where(eq(t.id, conn.id)),
  );
  return { orgId, conn };
}

function uazapiDeps(
  uazapi: ReturnType<typeof fakeUazapi>,
  evolution: ReturnType<typeof fakeEvolution>,
  url: (id: string, secret: string) => string | null = webhookUrl,
) {
  const pub = fakePublisher();
  return {
    pub,
    deps: { db, publish: pub.publish, cipher, evolution, uazapi, webhookUrl: url },
  };
}

describe("conferência do estado das conexões na Uazapi", () => {
  it("Uazapi desconectada vira disconnected e publica", async () => {
    const { orgId, conn } = await seedUazapi("connected", "uazapi");
    const uazapi = fakeUazapi({
      state: "disconnected",
      webhook: { enabled: true, url: webhookUrl(conn.id, SECRET) },
    });
    const evolution = fakeEvolution("open");
    const { pub, deps } = uazapiDeps(uazapi, evolution);

    expect(await checkConnectionStates(deps)).toBe(1);

    expect((await reloadConnection(db, conn.id))?.status).toBe("disconnected");
    expect(pub.published).toEqual([
      {
        orgId,
        event: { type: "connection.updated", connectionId: conn.id, state: "disconnected" },
      },
    ]);
    // Conexão da Uazapi nunca é perguntada à Evolution, e o token usado é o da própria conexão.
    expect(evolution.asked).toEqual([]);
    expect(uazapi.calls[0]).toBe(`getStatus:${TOKEN}`);
    expect(uazapi.set).toEqual([]); // o aviso estava certo: nada a religar
  });

  it("instância adormecida (hibernated) conta como desconectada; connecting e connected valem como são", async () => {
    const { conn } = await seedUazapi("connected", "uazapi");
    const run = async (state: UazapiStatus["state"]) => {
      const uazapi = fakeUazapi({
        state,
        webhook: { enabled: true, url: webhookUrl(conn.id, SECRET) },
      });
      await checkConnectionStates(uazapiDeps(uazapi, fakeEvolution("open")).deps);
      return (await reloadConnection(db, conn.id))?.status;
    };
    expect(await run("hibernated")).toBe("disconnected");
    expect(await run("connecting")).toBe("connecting");
    expect(await run("connected")).toBe("connected");
  });

  it("token recusado (401) ou instância que não existe mais (404): desconectada, sem mexer no aviso", async () => {
    for (const status of [401, 404]) {
      const { conn } = await seedUazapi("connected", "uazapi");
      const uazapi = fakeUazapi({ statusError: new UazapiError(status, null, null) });
      await checkConnectionStates(uazapiDeps(uazapi, fakeEvolution("open")).deps);
      expect((await reloadConnection(db, conn.id))?.status).toBe("disconnected");
      expect(uazapi.calls).toEqual([`getStatus:${TOKEN}`]);
    }
  });

  it("Uazapi fora do ar: não mexe no estado nem no aviso, e o erro não leva o token", async () => {
    const { conn } = await seedUazapi("connected", "uazapi");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const uazapi = fakeUazapi({ statusError: new TypeError(`fetch failed ${TOKEN}`) });
    const { pub, deps } = uazapiDeps(uazapi, fakeEvolution("open"));

    expect(await checkConnectionStates(deps)).toBe(0);

    expect((await reloadConnection(db, conn.id))?.status).toBe("connected");
    expect(pub.published).toEqual([]);
    expect(uazapi.calls).toEqual([`getStatus:${TOKEN}`]);
    expect(JSON.stringify(error.mock.calls)).not.toContain(TOKEN);
  });

  it("webhook desligado pela Uazapi é religado com a mesma URL", async () => {
    const { conn } = await seedUazapi("connected", "uazapi");
    const expected = webhookUrl(conn.id, SECRET);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const uazapi = fakeUazapi({ webhook: { enabled: false, url: expected } });

    const changed = await checkConnectionStates(uazapiDeps(uazapi, fakeEvolution("open")).deps);

    expect(changed).toBe(0); // o estado não mudou; só o aviso foi religado
    expect(uazapi.set).toEqual([{ token: TOKEN, url: expected }]);
    // O registro diz que religou, mas nunca traz a URL (nela vai o segredo) nem o token.
    expect(log).toHaveBeenCalledTimes(1);
    for (const spy of [log, error]) {
      const text = JSON.stringify(spy.mock.calls);
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain("/webhooks/uazapi/");
    }
    expect(String(log.mock.calls[0]?.[0])).toContain("webhook religado");
  });

  it("webhook com outra URL é corrigido; o certo e ligado fica como está; sem URL pública não mexe", async () => {
    const { conn } = await seedUazapi("connected", "uazapi");
    const expected = webhookUrl(conn.id, SECRET);
    vi.spyOn(console, "log").mockImplementation(() => {});

    const wrong = fakeUazapi({ webhook: { enabled: true, url: "https://antigo.exemplo.com/x" } });
    await checkConnectionStates(uazapiDeps(wrong, fakeEvolution("open")).deps);
    expect(wrong.set).toEqual([{ token: TOKEN, url: expected }]);

    const missing = fakeUazapi({ webhook: { enabled: true, url: null } });
    await checkConnectionStates(uazapiDeps(missing, fakeEvolution("open")).deps);
    expect(missing.set).toEqual([{ token: TOKEN, url: expected }]);

    const right = fakeUazapi({ webhook: { enabled: true, url: expected } });
    await checkConnectionStates(uazapiDeps(right, fakeEvolution("open")).deps);
    expect(right.set).toEqual([]);

    // Sem PUBLIC_WEBHOOK_BASE_URL no worker, nem consulta o aviso.
    const noBase = fakeUazapi({ webhook: { enabled: false, url: null } });
    await checkConnectionStates(uazapiDeps(noBase, fakeEvolution("open"), () => null).deps);
    expect(noBase.calls).toEqual([`getStatus:${TOKEN}`]);
    expect(noBase.set).toEqual([]);
  });

  it("falha ao consultar ou religar o aviso não impede o estado e não vaza o token nem a URL", async () => {
    const { conn } = await seedUazapi("connected", "uazapi");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    const cannotRead = fakeUazapi({
      state: "disconnected",
      webhookError: new UazapiError(500, null, { url: webhookUrl(conn.id, SECRET) }),
    });
    expect(await checkConnectionStates(uazapiDeps(cannotRead, fakeEvolution("open")).deps)).toBe(1);
    expect((await reloadConnection(db, conn.id))?.status).toBe("disconnected");

    const cannotSet = fakeUazapi({
      state: "disconnected",
      webhook: { enabled: false, url: null },
      setWebhookError: new TypeError(`fetch failed ${TOKEN} ${webhookUrl(conn.id, SECRET)}`),
    });
    await checkConnectionStates(uazapiDeps(cannotSet, fakeEvolution("open")).deps);

    expect(error).toHaveBeenCalled();
    const text = JSON.stringify(error.mock.calls);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(SECRET);
  });

  it("sem Uazapi configurada no worker, conexão da Uazapi fica como está", async () => {
    const { conn } = await seedUazapi("connected", "uazapi");
    const evolution = fakeEvolution("close");
    const { pub, deps } = evolutionDeps(evolution);
    expect(await checkConnectionStates(deps)).toBe(0);
    expect(evolution.asked).toEqual([]);
    expect((await reloadConnection(db, conn.id))?.status).toBe("connected");
    expect(pub.published).toEqual([]);
  });

  it("credencial ilegível: pula a conexão, sem derrubar as outras", async () => {
    const { conn } = await seedUazapi("connected", "uazapi");
    await schema.withSuperadmin(db, (tx) =>
      tx
        .update(schema.whatsappConnections)
        .set({ credentialsEncrypted: "v1:lixo:lixo:lixo" })
        .where(eq(schema.whatsappConnections.id, conn.id)),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    const uazapi = fakeUazapi({ state: "disconnected" });
    expect(await checkConnectionStates(uazapiDeps(uazapi, fakeEvolution("open")).deps)).toBe(0);
    expect(uazapi.calls).toEqual([]);
    expect((await reloadConnection(db, conn.id))?.status).toBe("connected");
  });

  it("conexão Meta é ignorada", async () => {
    const { conn } = await seedUazapi("connected", "meta");
    const evolution = fakeEvolution("close");
    const uazapi = fakeUazapi({ state: "disconnected" });
    const { pub, deps } = uazapiDeps(uazapi, evolution);

    expect(await checkConnectionStates(deps)).toBe(0);

    expect(evolution.asked).toEqual([]);
    expect(uazapi.calls).toEqual([]);
    expect((await reloadConnection(db, conn.id))?.status).toBe("connected");
    expect(pub.published).toEqual([]);
  });
});
