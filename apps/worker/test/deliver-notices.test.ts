import { randomUUID } from "node:crypto";
import type { Db } from "@nexo/db";
import * as schema from "@nexo/db";
import { createCipher, DEV_ENCRYPTION_KEY } from "@nexo/db";
import { truncateAll } from "@nexo/db/test";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { deliverAgentNotices } from "../src/agent/deliver-notices.ts";
import { fakePublisher, testDb } from "./helpers.ts";

/** O worker entrega ao n8n o aviso gravado pelo clique em Assumir/Devolver. */
const db: Db = testDb();
afterAll(() => db.$client.end());
const cipher = createCipher(DEV_ENCRYPTION_KEY);
const SECRET = "nexo_wh_segredo-de-teste";

let calls: { url: string; auth: string | null; body: Record<string, unknown> }[];
let n8nStatus: number;
const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const headers = new Headers(init?.headers);
  calls.push({
    url: String(url),
    auth: headers.get("authorization"),
    body: JSON.parse(String(init?.body ?? "{}")),
  });
  return new Response(null, { status: n8nStatus });
}) as typeof fetch;

let orgId: string;
let conversationId: string;
let agentId: string;
const T0 = new Date("2026-12-28T12:00:00.000Z");

beforeEach(async () => {
  await truncateAll(db);
  calls = [];
  n8nStatus = 200;
  orgId = randomUUID();
  await db
    .insert(schema.organization)
    .values({ id: orgId, name: "Clínica", slug: `o-${orgId.slice(0, 8)}`, createdAt: new Date() });
  await schema.withOrg(db, orgId, async (tx) => {
    const [agent] = await tx
      .insert(schema.agents)
      .values({
        organizationId: orgId,
        name: "Ana",
        webhookUrl: "https://n8n.exemplo.com/webhook/nexo-assumir",
        webhookSecretEncrypted: cipher.encrypt(SECRET),
      })
      .returning();
    const [contact] = await tx
      .insert(schema.contacts)
      .values({ organizationId: orgId, name: "Paciente", phone: "+5551900000001" })
      .returning();
    const [conn] = await tx
      .insert(schema.whatsappConnections)
      .values({ organizationId: orgId, instanceName: `nexo-${orgId.slice(0, 8)}` })
      .returning();
    const [cv] = await tx
      .insert(schema.conversations)
      .values({ organizationId: orgId, contactId: contact?.id ?? "", connectionId: conn?.id ?? "" })
      .returning();
    agentId = agent?.id ?? "";
    conversationId = cv?.id ?? "";
    await schema.queueAgentNotice(tx, {
      organizationId: orgId,
      conversationId,
      agentId,
      action: "assumida",
      phone: "+5551900000001",
      by: { id: "user-1", name: "Rafael" },
      now: T0,
    });
  });
});

const notice = async () =>
  (
    await schema.withSuperadmin(db, (tx) =>
      tx
        .select()
        .from(schema.agentNotices)
        .where(eq(schema.agentNotices.conversationId, conversationId)),
    )
  )[0];

describe("entregar avisos ao n8n", () => {
  it("entrega com o segredo decifrado e o contrato, e avisa a tela", async () => {
    const realtime = fakePublisher();
    const result = await deliverAgentNotices({
      db,
      cipher,
      publish: realtime.publish,
      fetch: fakeFetch,
      now: () => new Date(T0.getTime() + 1000),
    });
    expect(result).toEqual({ delivered: 1, failed: 0 });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://n8n.exemplo.com/webhook/nexo-assumir");
    expect(calls[0]?.auth).toBe(`Bearer ${SECRET}`);
    expect(calls[0]?.body).toMatchObject({
      evento: "conversa.assumida",
      telefone: "+5551900000001",
      atendimento_humano: true,
      por: { id: "user-1", nome: "Rafael" },
      em: T0.toISOString(),
    });
    expect((await notice())?.status).toBe("entregue");
    expect(realtime.published).toEqual([
      { orgId, event: { type: "conversation.updated", conversationId } },
    ]);
  });

  it("n8n fora: marca a falha, avisa a tela e entrega quando o n8n volta", async () => {
    const realtime = fakePublisher();
    n8nStatus = 503;
    const at = (ms: number) => () => new Date(T0.getTime() + ms);
    expect(
      await deliverAgentNotices({
        db,
        cipher,
        publish: realtime.publish,
        fetch: fakeFetch,
        now: at(0),
      }),
    ).toEqual({ delivered: 0, failed: 1 });
    expect(await notice()).toMatchObject({ status: "falhou", lastError: "O n8n respondeu 503." });
    expect(realtime.published).toHaveLength(1);

    n8nStatus = 200;
    // antes da hora da nova tentativa, nada sai
    expect(await deliverAgentNotices({ db, cipher, fetch: fakeFetch, now: at(1000) })).toEqual({
      delivered: 0,
      failed: 0,
    });
    expect(await deliverAgentNotices({ db, cipher, fetch: fakeFetch, now: at(5000) })).toEqual({
      delivered: 1,
      failed: 0,
    });
    expect((await notice())?.status).toBe("entregue");
    // mesmo event_id nas duas tentativas: o n8n grava uma vez só
    expect(calls[0]?.body.event_id).toBe(calls[1]?.body.event_id);
  });

  it("segredo que não decifra: falha sem chamar o n8n e sem expor nada", async () => {
    await schema.withSuperadmin(db, (tx) =>
      tx
        .update(schema.agents)
        .set({ webhookSecretEncrypted: "v1:corrompido:x:y" })
        .where(eq(schema.agents.id, agentId)),
    );
    expect(await deliverAgentNotices({ db, cipher, fetch: fakeFetch, now: () => T0 })).toEqual({
      delivered: 0,
      failed: 1,
    });
    expect(calls).toEqual([]);
    expect((await notice())?.lastError).toBe("O segredo do webhook não pôde ser lido. Gere outro.");
  });
});
