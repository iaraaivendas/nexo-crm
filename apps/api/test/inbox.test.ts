import { randomUUID } from "node:crypto";
import { request } from "node:http";
import * as schema from "@nexo/db";
import { type EvolutionClient, EvolutionError, type MediaToSend } from "@nexo/evolution";
import type { RealtimeEvent } from "@nexo/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RealtimeHub } from "../src/realtime/hub.ts";
import { createTestApp, memberSession, seedOrganization, type TestContext } from "./helpers.ts";

const published: RealtimeEvent[] = [];
const fakeRealtime = {
  publish: async (_org: string, event: RealtimeEvent) => {
    published.push(event);
  },
  close: async () => {},
} as unknown as RealtimeHub;

type Call = {
  op: string;
  to: string;
  text?: string;
  media?: MediaToSend;
  rowStatus?: string | null;
};
const calls: Call[] = [];
let failNext = false;
/** O eco do envio chega (o worker grava o waMessageId) e só depois a Evolution estoura o tempo. */
let echoThenTimeout = false;
let ctx: TestContext;

async function statusOfLatestOut() {
  const [row] = await schema.withSuperadmin(ctx.db, (tx) =>
    tx
      .select({ status: schema.messages.status })
      .from(schema.messages)
      .where(eq(schema.messages.direction, "out")),
  );
  return row?.status ?? null;
}

const fakeEvolution = {
  async sendText(_instance: string, to: string, text: string) {
    calls.push({ op: "sendText", to, text, rowStatus: await statusOfLatestOut() });
    if (echoThenTimeout) {
      echoThenTimeout = false;
      await schema.withSuperadmin(ctx.db, (tx) =>
        tx
          .update(schema.messages)
          .set({ waMessageId: "WA-ECO", status: "enviada" })
          .where(eq(schema.messages.direction, "out")),
      );
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    }
    if (failNext) {
      failNext = false;
      throw new EvolutionError(500, { message: "boom" });
    }
    return { waMessageId: `WA-${randomUUID()}` };
  },
  async sendMedia(_instance: string, to: string, media: MediaToSend) {
    calls.push({ op: "sendMedia", to, media });
    return { waMessageId: `WA-${randomUUID()}` };
  },
} as unknown as EvolutionClient;

let orgId: string;
let me: { cookie: string; userId: string };
let colleague: { cookie: string; userId: string };
let conversationId: string;
let contactId: string;
let connectionId: string;

async function seedConversation(
  org: string,
  connId: string,
  values: {
    name: string;
    phone: string;
    status?: "aberta" | "resolvida";
    assignedTo?: string | null;
  },
) {
  return schema.withOrg(ctx.db, org, async (tx) => {
    const [contact] = await tx
      .insert(schema.contacts)
      .values({ organizationId: org, name: values.name, phone: values.phone, origin: "whatsapp" })
      .returning();
    if (!contact) throw new Error("sem contato");
    const sentAt = new Date(Date.now() - 20 * 60_000);
    const [conv] = await tx
      .insert(schema.conversations)
      .values({
        organizationId: org,
        connectionId: connId,
        contactId: contact.id,
        status: values.status ?? "aberta",
        assignedTo: values.assignedTo ?? null,
        unread: 1,
        awaitingSince: sentAt,
        lastMessageAt: sentAt,
        lastMessagePreview: "Oi, quero saber do procedimento",
      })
      .returning();
    if (!conv) throw new Error("sem conversa");
    await tx.insert(schema.messages).values({
      organizationId: org,
      conversationId: conv.id,
      connectionId: connId,
      waMessageId: `IN-${randomUUID()}`,
      direction: "in",
      author: "contact",
      type: "text",
      text: "Oi, quero saber do procedimento",
      sentAt,
    });
    return { contact, conv };
  });
}

beforeEach(async () => {
  if (ctx) await ctx.close();
  calls.length = 0;
  failNext = false;
  echoThenTimeout = false;
  published.length = 0;
  ctx = await createTestApp({ evolution: fakeEvolution, realtime: fakeRealtime });
  const org = await seedOrganization(ctx.db, { plan: "premium" });
  orgId = org.id;
  me = await memberSession(ctx, orgId, "eu@exemplo.com", "usuario");
  colleague = await memberSession(ctx, orgId, "colega@exemplo.com", "usuario");
  const [conn] = await schema.withOrg(ctx.db, orgId, (tx) =>
    tx
      .insert(schema.whatsappConnections)
      .values({ organizationId: orgId, instanceName: "nexo-dev", status: "connected" })
      .returning(),
  );
  if (!conn) throw new Error("sem conexão");
  connectionId = conn.id;
  const seeded = await seedConversation(orgId, connectionId, {
    name: "Paciente Teste",
    phone: "+5551900000001",
  });
  conversationId = seeded.conv.id;
  contactId = seeded.contact.id;
});
afterAll(() => ctx.close());

const get = (url: string, cookie = me.cookie) =>
  ctx.app.inject({ method: "GET", url, headers: { cookie } });
const send = (payload: unknown, cookie = me.cookie, id = conversationId) =>
  ctx.app.inject({
    method: "POST",
    url: `/api/org/conversations/${id}/messages`,
    headers: { cookie },
    payload: payload as Record<string, unknown>,
  });

describe("caixa: lista, filtros e contagens", () => {
  it("lista com contato, última mensagem, não lidas e espera", async () => {
    const res = await get("/api/org/conversations");
    expect(res.statusCode).toBe(200);
    const list = res.json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: conversationId,
      contact: { id: contactId, name: "Paciente Teste", phone: "+5551900000001", avatarUrl: null },
      status: "aberta",
      assignedTo: null,
      unread: 1,
      lastMessage: {
        text: "Oi, quero saber do procedimento",
        type: "text",
        author: { type: "contact" },
      },
      aiHandling: false,
      handoff: null,
      deal: null,
    });
    expect(typeof list[0].awaitingSince).toBe("string");
  });

  it("filtros minhas, não atribuídas, resolvidas, aguardando e busca", async () => {
    const mine = await seedConversation(orgId, connectionId, {
      name: "Minha Paciente",
      phone: "+5551900000002",
      assignedTo: me.userId,
    });
    await seedConversation(orgId, connectionId, {
      name: "Da Colega",
      phone: "+5551900000003",
      assignedTo: colleague.userId,
    });
    const resolved = await seedConversation(orgId, connectionId, {
      name: "Resolvida",
      phone: "+5551900000004",
      status: "resolvida",
    });
    const ids = async (url: string) =>
      ((await get(url)).json() as { id: string }[]).map((c) => c.id).sort();

    expect(await ids("/api/org/conversations?filter=minhas")).toEqual([mine.conv.id]);
    expect(await ids("/api/org/conversations?filter=nao_atribuidas")).toEqual([conversationId]);
    expect(await ids("/api/org/conversations?filter=resolvidas")).toEqual([resolved.conv.id]);
    expect(await ids("/api/org/conversations?filter=todas")).toHaveLength(3);
    expect(await ids("/api/org/conversations?filter=aguardando")).toHaveLength(3);
    expect(await ids("/api/org/conversations?q=minha")).toEqual([mine.conv.id]);
    expect(await ids("/api/org/conversations?q=0000002")).toEqual([mine.conv.id]);

    const counts = (await get("/api/org/conversations/counts")).json();
    expect(counts).toEqual({
      todas: 3,
      minhas: 1,
      nao_atribuidas: 1,
      resolvidas: 1,
      aguardando: 3,
      unread: 3,
    });
  });

  it("conversa que a Ana conduz não conta como aguardando", async () => {
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.update(schema.conversations).set({ aiHandling: true }),
    );
    const [conv] = (await get("/api/org/conversations")).json();
    expect(conv).toMatchObject({ aiHandling: true, awaitingSince: null });
    expect((await get("/api/org/conversations?filter=aguardando")).json()).toEqual([]);
  });

  it("quem falou há menos de 15 min ainda não está aguardando (mesma regra do painel)", async () => {
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.update(schema.conversations).set({ awaitingSince: new Date(Date.now() - 5 * 60_000) }),
    );
    expect((await get("/api/org/conversations?filter=aguardando")).json()).toEqual([]);
    expect((await get("/api/org/conversations/counts")).json()).toMatchObject({ aguardando: 0 });
    // O chip "Aguardando" segue a mesma regra: antes dos 15 min, nada.
    expect((await get("/api/org/conversations")).json()[0].awaitingSince).toBeNull();
  });

  it("conversa resolvida não aparece como aguardando", async () => {
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.update(schema.conversations).set({ status: "resolvida" }),
    );
    const [conv] = (await get("/api/org/conversations?filter=resolvidas")).json();
    expect(conv).toMatchObject({ status: "resolvida", awaitingSince: null });
  });

  it("detalhe traz a conexão; conversa de outra organização dá 404", async () => {
    const res = await get(`/api/org/conversations/${conversationId}`);
    expect(res.json()).toMatchObject({
      id: conversationId,
      connection: { id: connectionId, status: "connected" },
    });
    const other = await seedOrganization(ctx.db);
    const [otherConn] = await schema.withOrg(ctx.db, other.id, (tx) =>
      tx
        .insert(schema.whatsappConnections)
        .values({ organizationId: other.id, instanceName: "outra", status: "connected" })
        .returning(),
    );
    const foreign = await seedConversation(other.id, otherConn?.id ?? "", {
      name: "Alheio",
      phone: "+5551900000009",
    });
    expect((await get(`/api/org/conversations/${foreign.conv.id}`)).statusCode).toBe(404);
    expect((await get(`/api/org/conversations/${foreign.conv.id}/messages`)).statusCode).toBe(404);
    expect((await send({ text: "oi" }, me.cookie, foreign.conv.id)).statusCode).toBe(404);
    expect(calls).toHaveLength(0);
  });
});

describe("caixa: atribuir, resolver e ler", () => {
  it("atribuir grava a linha do tempo e devolve o responsável", async () => {
    const res = await ctx.app.inject({
      method: "PATCH",
      url: `/api/org/conversations/${conversationId}`,
      headers: { cookie: me.cookie },
      payload: { assignedTo: colleague.userId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().assignedTo).toEqual({ id: colleague.userId, name: "Pessoa Teste" });
    const timeline = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.timelineEvents),
    );
    expect(timeline).toHaveLength(1);
    expect(timeline[0]).toMatchObject({
      type: "atribuicao",
      contactId,
      author: `user:${me.userId}`,
      data: { conversationId, from: null, to: colleague.userId },
    });
  });

  it("atribuir a quem não é da organização → 422", async () => {
    const res = await ctx.app.inject({
      method: "PATCH",
      url: `/api/org/conversations/${conversationId}`,
      headers: { cookie: me.cookie },
      payload: { assignedTo: randomUUID() },
    });
    expect(res.statusCode).toBe(422);
  });

  it("resolver e reabrir", async () => {
    const patch = (status: string) =>
      ctx.app.inject({
        method: "PATCH",
        url: `/api/org/conversations/${conversationId}`,
        headers: { cookie: me.cookie },
        payload: { status },
      });
    expect((await patch("resolvida")).json().status).toBe("resolvida");
    const [conv] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.conversations),
    );
    expect(conv?.resolvedAt).toBeInstanceOf(Date);
    expect((await patch("aberta")).json().status).toBe("aberta");
  });

  it("marcar como lida zera não lidas", async () => {
    const res = await ctx.app.inject({
      method: "POST",
      url: `/api/org/conversations/${conversationId}/read`,
      headers: { cookie: me.cookie },
    });
    expect(res.statusCode).toBe(204);
    expect((await get(`/api/org/conversations/${conversationId}`)).json().unread).toBe(0);
  });
});

describe("caixa: mensagens", () => {
  it("histórico em ordem crescente, 50 por página", async () => {
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.insert(schema.messages).values(
        Array.from({ length: 60 }, (_, i) => ({
          organizationId: orgId,
          conversationId,
          connectionId,
          waMessageId: `H-${i}`,
          direction: "in" as const,
          author: "contact" as const,
          type: "text" as const,
          text: `m${i}`,
          sentAt: new Date(Date.now() - (60 - i) * 1000),
        })),
      ),
    );
    const first = (await get(`/api/org/conversations/${conversationId}/messages`)).json();
    expect(first.items).toHaveLength(50);
    expect(first.items.at(-1).text).toBe("m59");
    expect(first.items[0].text).toBe("m10");
    expect(typeof first.nextBefore).toBe("string");
    const second = (
      await get(
        `/api/org/conversations/${conversationId}/messages?before=${encodeURIComponent(first.nextBefore)}`,
      )
    ).json();
    expect(second.items).toHaveLength(11);
    expect(second.items[0].text).toBe("Oi, quero saber do procedimento");
    expect(second.nextBefore).toBeNull();
  });

  it("mensagens no mesmo instante não somem nem repetem entre páginas", async () => {
    const same = new Date(Date.now() - 1000);
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.insert(schema.messages).values(
        Array.from({ length: 60 }, (_, i) => ({
          organizationId: orgId,
          conversationId,
          connectionId,
          waMessageId: `T-${i}`,
          direction: "in" as const,
          author: "contact" as const,
          type: "text" as const,
          text: `t${i}`,
          sentAt: same,
        })),
      ),
    );
    const ids: string[] = [];
    let before: string | null = null;
    for (let page = 0; page < 5; page++) {
      const url: string = `/api/org/conversations/${conversationId}/messages${
        before ? `?before=${encodeURIComponent(before)}` : ""
      }`;
      const body = (await get(url)).json();
      ids.unshift(...body.items.map((m: { id: string }) => m.id));
      before = body.nextBefore;
      if (!before) break;
    }
    expect(before).toBeNull();
    expect(ids).toHaveLength(61);
    expect(new Set(ids).size).toBe(61);
  });

  it("envio de texto responde na hora como enviando e termina enviada em segundo plano", async () => {
    const res = await send({ text: "Olá! Temos horário amanhã." });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      conversationId,
      direction: "out",
      author: { type: "user", id: me.userId, name: "Pessoa Teste" },
      type: "text",
      text: "Olá! Temos horário amanhã.",
      status: "enviando",
      error: null,
      media: null,
    });
    await vi.waitFor(async () => {
      const page = (await get(`/api/org/conversations/${conversationId}/messages`)).json();
      expect(page.items.at(-1)).toMatchObject({ id: res.json().id, status: "enviada" });
    });
    expect(calls).toEqual([
      {
        op: "sendText",
        to: "+5551900000001",
        text: "Olá! Temos horário amanhã.",
        rowStatus: "enviando",
      },
    ]);
    // A tela toca o som só para mensagem que chega; a enviada pela equipe vai como "out".
    expect(published).toContainEqual({
      type: "message.created",
      conversationId,
      messageId: res.json().id,
      direction: "out",
    });
    const [conv] = (await get("/api/org/conversations")).json();
    expect(conv).toMatchObject({
      unread: 0,
      awaitingSince: null,
      lastMessage: { text: "Olá! Temos horário amanhã.", author: { type: "user" } },
    });
  });

  it("Evolution 500 → falhou, continua listada; retry reenvia", async () => {
    failNext = true;
    const res = await send({ text: "vai falhar" });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: "enviando" });
    await vi.waitFor(
      async () => {
        const page = (await get(`/api/org/conversations/${conversationId}/messages`)).json();
        expect(page.items.at(-1)).toMatchObject({ text: "vai falhar", status: "falhou" });
        expect(page.items.at(-1).error).toBeTruthy();
      },
      { timeout: 20_000, interval: 100 },
    );

    const retry = await ctx.app.inject({
      method: "POST",
      url: `/api/org/messages/${res.json().id}/retry`,
      headers: { cookie: me.cookie },
    });
    expect(retry.statusCode).toBe(200);
    expect(retry.json()).toMatchObject({ status: "enviada", error: null });
    expect(calls.filter((c) => c.op === "sendText")).toHaveLength(2);

    const again = await ctx.app.inject({
      method: "POST",
      url: `/api/org/messages/${res.json().id}/retry`,
      headers: { cookie: me.cookie },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: "not_failed" });
  });

  it("dois cliques em reenviar ao mesmo tempo enviam uma vez só", async () => {
    failNext = true;
    const res = await send({ text: "vai falhar" });
    await vi.waitFor(
      async () => {
        const page = (await get(`/api/org/conversations/${conversationId}/messages`)).json();
        expect(page.items.at(-1)).toMatchObject({ status: "falhou" });
      },
      { timeout: 20_000, interval: 100 },
    );
    const retry = () =>
      ctx.app.inject({
        method: "POST",
        url: `/api/org/messages/${res.json().id}/retry`,
        headers: { cookie: me.cookie },
      });
    const results = await Promise.all([retry(), retry(), retry()]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409, 409]);
    expect(calls.filter((c) => c.op === "sendText")).toHaveLength(2);
  });

  it("conversa numa conexão além do limite do plano (só leitura) não envia nem reenvia", async () => {
    const [extra] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .insert(schema.whatsappConnections)
        .values({ organizationId: orgId, instanceName: "nexo-extra", status: "connected" })
        .returning(),
    );
    if (!extra) throw new Error("sem conexão extra");
    const other = await seedConversation(orgId, extra.id, {
      name: "Outra Paciente",
      phone: "+5551900000099",
    });
    await ctx.db
      .update(schema.organization)
      .set({ limitOverrides: { whatsappConnections: 1 } })
      .where(eq(schema.organization.id, orgId));

    const res = await send({ text: "oi" }, me.cookie, other.conv.id);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "read_only" });
    expect(calls).toHaveLength(0);

    const [failed] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .insert(schema.messages)
        .values({
          organizationId: orgId,
          conversationId: other.conv.id,
          direction: "out",
          author: `user:${me.userId}`,
          type: "text",
          text: "antiga",
          status: "falhou",
          sentAt: new Date(),
        })
        .returning(),
    );
    const retry = await ctx.app.inject({
      method: "POST",
      url: `/api/org/messages/${failed?.id}/retry`,
      headers: { cookie: me.cookie },
    });
    expect(retry.statusCode).toBe(403);
    expect(retry.json()).toEqual({ error: "read_only" });
    expect(calls).toHaveLength(0);

    // A conexão dentro do limite continua enviando.
    expect((await send({ text: "oi" })).statusCode).toBe(201);
  });

  it("eco chega antes do tempo esgotar: fica enviada e não oferece 'Tentar de novo' (duplicaria)", async () => {
    failNext = true;
    const res = await send({ text: "Oi, tudo bem?" });
    await vi.waitFor(
      async () => {
        const page = (await get(`/api/org/conversations/${conversationId}/messages`)).json();
        expect(page.items.at(-1)).toMatchObject({ text: "Oi, tudo bem?", status: "falhou" });
      },
      { timeout: 30_000, interval: 100 },
    );

    echoThenTimeout = true;
    const retry = await ctx.app.inject({
      method: "POST",
      url: `/api/org/messages/${res.json().id}/retry`,
      headers: { cookie: me.cookie },
    });
    expect(retry.statusCode).toBe(200);
    expect(retry.json()).toMatchObject({ status: "enviada", error: null });

    const again = await ctx.app.inject({
      method: "POST",
      url: `/api/org/messages/${res.json().id}/retry`,
      headers: { cookie: me.cookie },
    });
    expect(again.statusCode).toBe(409);
  });

  it("conversa que a Ana conduz → 409 ai_handling", async () => {
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.update(schema.conversations).set({ aiHandling: true }),
    );
    const res = await send({ text: "oi" });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "ai_handling" });
    expect(calls).toHaveLength(0);
  });

  it("texto vazio → 422", async () => {
    expect((await send({ text: "   " })).statusCode).toBe(422);
  });

  it("arquivo vai como mídia, com a legenda mesmo chegando depois do arquivo", async () => {
    const boundary = "----nexo";
    // O corte da rede cai no meio da parte de texto: o arquivo já terminou, a legenda ainda não chegou.
    const firstChunk = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="file"; filename="antes.jpg"',
      "Content-Type: image/jpeg",
      "",
      "JPEGDATA",
      `--${boundary}`,
      'Content-Disposition: form-data; name="text"',
      "",
      "",
    ].join("\r\n");
    const secondChunk = ["Segue a foto", `--${boundary}--`, ""].join("\r\n");
    // Servidor de verdade: o inject junta o corpo antes de entregar e esconderia o problema.
    const address = await ctx.app.listen({ port: 0, host: "127.0.0.1" });
    const res = await new Promise<{ statusCode: number; body: string }>((resolve, reject) => {
      const req = request(
        `${address}/api/org/conversations/${conversationId}/messages`,
        {
          method: "POST",
          headers: {
            cookie: me.cookie,
            "content-type": `multipart/form-data; boundary=${boundary}`,
          },
        },
        (r) => {
          let data = "";
          r.on("data", (chunk) => {
            data += chunk;
          });
          r.on("end", () => resolve({ statusCode: r.statusCode ?? 0, body: data }));
        },
      );
      req.on("error", reject);
      req.write(firstChunk);
      setTimeout(() => req.end(secondChunk), 50);
    });
    expect(res.statusCode).toBe(201);
    const msg = JSON.parse(res.body);
    expect(msg).toMatchObject({
      type: "image",
      text: "Segue a foto",
      status: "enviando",
      media: { mimetype: "image/jpeg", fileName: "antes.jpg", size: 8 },
    });
    expect(msg.media.url).toMatch(/^http:\/\/localhost:5173\/api\/media\?/);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({
      op: "sendMedia",
      to: "+5551900000001",
      media: {
        mediatype: "image",
        mimetype: "image/jpeg",
        fileName: "antes.jpg",
        caption: "Segue a foto",
        mediaBase64: Buffer.from("JPEGDATA").toString("base64"),
      },
    });
  });

  it("limite de 30 envios por minuto por usuário → 429", async () => {
    for (let i = 0; i < 30; i++) expect((await send({ text: `m${i}` })).statusCode).toBe(201);
    const res = await send({ text: "demais" });
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toBe("rate_limited");
    expect((await send({ text: "colega pode" }, colleague.cookie)).statusCode).toBe(201);
  });
});
