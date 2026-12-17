import { randomUUID } from "node:crypto";
import * as schema from "@nexo/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { loggerOptions } from "../src/logger.ts";
import { createTestApp, seedOrganization, type TestContext, testConfig } from "./helpers.ts";

// Aviso `messages` de texto no formato da Uazapi; o `token` da instância vem na raiz de todo aviso.
const textMessage = {
  EventType: "messages",
  owner: "5511999990000",
  BaseUrl: "https://srv.uazapi.com",
  instanceName: "nexo-teste",
  chat: { id: "r1", wa_chatid: "5511888888888@s.whatsapp.net", wa_isGroup: false },
  message: {
    id: "5511999990000:3EB0TEXTO0001",
    chatid: "5511888888888@s.whatsapp.net",
    sender: "5511888888888@s.whatsapp.net",
    fromMe: false,
    isGroup: false,
    wasSentByApi: false,
    messageTimestamp: 1765800000000,
    messageid: "3EB0TEXTO0001",
    messageType: "Conversation",
    text: "oi",
  },
};

let ctx: TestContext;
beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp({ withQueues: true });
  await ctx.queues?.uazapiEvents.obliterate({ force: true });
});
afterAll(() => ctx.close());

const TOKEN = "TOKEN-DA-INSTANCIA-A";
const SECRET = "SEGREDO-DA-CONEXAO-A";

interface Seed {
  organizationId: string;
  connectionId: string;
  instanceName: string;
}

async function connection(
  opts: {
    provider?: "evolution" | "uazapi";
    token?: string | null;
    secret?: string | null;
    instanceName?: string;
  } = {},
): Promise<Seed> {
  const { provider = "uazapi", token = TOKEN, secret = SECRET } = opts;
  const instanceName = opts.instanceName ?? `uazapi-${randomUUID().slice(0, 8)}`;
  const org = await seedOrganization(ctx.db, { plan: "premium" });
  const [row] = await schema.withOrg(ctx.db, org.id, (tx) =>
    tx
      .insert(schema.whatsappConnections)
      .values({
        organizationId: org.id,
        instanceName,
        provider,
        credentialsEncrypted: token ? ctx.app.cipher.encrypt(token) : null,
        webhookSecretEncrypted: secret ? ctx.app.cipher.encrypt(secret) : null,
      })
      .returning({ id: schema.whatsappConnections.id }),
  );
  if (!row) throw new Error("falha ao criar a conexão");
  return { organizationId: org.id, connectionId: row.id, instanceName };
}

const payload = (token: string = TOKEN) => ({ ...textMessage, token });

const post = (connectionId: string, secret: string, body: unknown = payload()) =>
  ctx.app.inject({
    method: "POST",
    url: `/webhooks/uazapi/${connectionId}/${secret}`,
    payload: body as object,
  });

const events = () => schema.withSuperadmin(ctx.db, (tx) => tx.select().from(schema.webhookEvents));

const queued = async () => {
  const counts = await ctx.queues?.uazapiEvents.getJobCounts("waiting", "delayed", "active");
  return (counts?.waiting ?? 0) + (counts?.delayed ?? 0) + (counts?.active ?? 0);
};

describe("POST /webhooks/uazapi/:connectionId/:secret", () => {
  it("segredo errado → 404", async () => {
    const a = await connection();
    const res = await post(a.connectionId, "errado");
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "not_found" });
    expect(await events()).toHaveLength(0);
    expect(await queued()).toBe(0);
  });

  it("segredo de outra conexão → 404", async () => {
    const a = await connection({ token: "TOKEN-A", secret: "SEGREDO-A" });
    await connection({ token: "TOKEN-B", secret: "SEGREDO-B" });
    const res = await post(a.connectionId, "SEGREDO-B", payload("TOKEN-A"));
    expect(res.statusCode).toBe(404);
    expect(await events()).toHaveLength(0);
  });

  it("conexão Evolution nessa rota → 404", async () => {
    const evo = await connection({ provider: "evolution" });
    const res = await post(evo.connectionId, SECRET);
    expect(res.statusCode).toBe(404);
    expect(await events()).toHaveLength(0);
  });

  it("conexão Uazapi sem segredo cadastrado → 404", async () => {
    const a = await connection({ secret: null });
    const res = await post(a.connectionId, SECRET);
    expect(res.statusCode).toBe(404);
    expect(await events()).toHaveLength(0);
  });

  it("conexão inexistente → 404", async () => {
    const res = await post(randomUUID(), SECRET);
    expect(res.statusCode).toBe(404);
  });

  it("connectionId que não é UUID → 404, sem consultar o banco", async () => {
    await connection();
    const res = await post("nao-e-um-uuid", SECRET);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "not_found" });
  });

  it("segredo errado é recusado antes de ler o corpo (JSON quebrado → 404, não 400)", async () => {
    const a = await connection();
    const res = await ctx.app.inject({
      method: "POST",
      url: `/webhooks/uazapi/${a.connectionId}/errado`,
      headers: { "content-type": "application/json" },
      payload: "{ isto não é json",
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "not_found" });
  });

  it("token do corpo diferente → 200 e nada gravado", async () => {
    const a = await connection();
    const res = await post(a.connectionId, SECRET, payload("TOKEN-DE-OUTRA-INSTANCIA"));
    expect(res.statusCode).toBe(200);
    expect(await events()).toHaveLength(0);
    expect(await queued()).toBe(0);
  });

  it("corpo sem token → 200 e nada gravado", async () => {
    const a = await connection();
    const { token: _token, ...semToken } = payload();
    const res = await post(a.connectionId, SECRET, semToken);
    expect(res.statusCode).toBe(200);
    expect(await events()).toHaveLength(0);
  });

  it("token que não é texto → 200 e nada gravado", async () => {
    const a = await connection();
    const res = await post(a.connectionId, SECRET, { ...payload(), token: 123 });
    expect(res.statusCode).toBe(200);
    expect(await events()).toHaveLength(0);
  });

  it("evento válido grava sem o token e enfileira 1 job", async () => {
    const a = await connection();
    const res = await post(a.connectionId, SECRET);
    expect(res.statusCode).toBe(200);

    const rows = await events();
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({
      organizationId: a.organizationId,
      connectionId: a.connectionId,
      source: "uazapi",
      event: "messages",
      instance: a.instanceName,
      processedAt: null,
      error: null,
    });
    expect(JSON.stringify(row?.payload)).not.toContain(TOKEN);
    expect(row?.payload).not.toHaveProperty("token");
    // O resto do aviso fica como veio.
    const { token: _token, ...resto } = payload();
    expect(row?.payload).toEqual(resto);

    expect(await queued()).toBe(1);
    const [job] = (await ctx.queues?.uazapiEvents.getJobs(["waiting"])) ?? [];
    expect(job?.data).toEqual({ eventId: row?.id });
    expect(job?.id).toBe(row?.id);
  });

  it("token repetido em qualquer nível do aviso também não é gravado", async () => {
    const a = await connection();
    const body = {
      ...payload(),
      chat: { ...textMessage.chat, token: TOKEN },
      message: { ...textMessage.message, extra: [{ token: TOKEN, ok: 1 }] },
    };
    const res = await post(a.connectionId, SECRET, body);
    expect(res.statusCode).toBe(200);

    const [row] = await events();
    expect(row).toBeDefined();
    expect(JSON.stringify(row?.payload)).not.toContain(TOKEN);
    expect(row?.payload).toMatchObject({
      EventType: "messages",
      chat: { id: "r1", wa_chatid: "5511888888888@s.whatsapp.net" },
      message: { messageid: "3EB0TEXTO0001", extra: [{ ok: 1 }] },
    });
  });

  it("corpo acima de 5 MB → 413 e nada gravado", async () => {
    const a = await connection();
    const res = await post(a.connectionId, SECRET, {
      ...payload(),
      lixo: "A".repeat(5 * 1024 * 1024 + 1),
    });
    expect(res.statusCode).toBe(413);
    expect(await events()).toHaveLength(0);
  });

  it('aviso sem EventType grava como "desconhecido"', async () => {
    const a = await connection();
    const { EventType: _tipo, ...semTipo } = payload();
    const res = await post(a.connectionId, SECRET, semTipo);
    expect(res.statusCode).toBe(200);
    const [row] = await events();
    expect(row?.event).toBe("desconhecido");
  });

  it("o segredo da URL e o token não vão para o log", async () => {
    const lines: string[] = [];
    const app = await buildApp(
      { db: ctx.db, config: testConfig, evolution: null, queues: null, sendMail: async () => {} },
      { logger: { ...loggerOptions, stream: { write: (line: string) => void lines.push(line) } } },
    );
    try {
      const a = await connection();
      const ok = await app.inject({
        method: "POST",
        url: `/webhooks/uazapi/${a.connectionId}/${SECRET}`,
        payload: payload(),
      });
      expect(ok.statusCode).toBe(200);
      const wrongToken = await app.inject({
        method: "POST",
        url: `/webhooks/uazapi/${a.connectionId}/${SECRET}`,
        payload: payload("TOKEN-ERRADO-QUE-NAO-PODE-VAZAR"),
      });
      expect(wrongToken.statusCode).toBe(200);
    } finally {
      await app.close();
    }
    const log = lines.join("\n");
    expect(log).toContain("incoming request");
    expect(log).toContain("/webhooks/uazapi/");
    expect(log).toContain("/***");
    expect(log).not.toContain(SECRET);
    expect(log).not.toContain(TOKEN);
    expect(log).not.toContain("TOKEN-ERRADO-QUE-NAO-PODE-VAZAR");
  });
});
