import * as schema from "@nexo/db";
import type { RealtimeEvent } from "@nexo/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { RealtimeHub } from "../src/realtime/hub.ts";
import { createTestApp, memberSession, seedOrganization, type TestContext } from "./helpers.ts";

/**
 * "Assumir conversa" (decisão do Matheus, 14/12/2026): sempre disponível enquanto a Ana
 * atende; a conversa passa para quem clicou e a Ana fica pausada no contato até alguém
 * devolver.
 */
const published: RealtimeEvent[] = [];
const fakeRealtime = {
  publish: async (_org: string, event: RealtimeEvent) => {
    published.push(event);
  },
  close: async () => {},
} as unknown as RealtimeHub;

let ctx: TestContext;
let orgId: string;
let rafael: { cookie: string; userId: string };
let conversationId: string;
let contactId: string;
let dealId: string;

beforeEach(async () => {
  if (ctx) await ctx.close();
  published.length = 0;
  ctx = await createTestApp({ realtime: fakeRealtime });
  orgId = (await seedOrganization(ctx.db, { plan: "premium" })).id;
  rafael = await memberSession(ctx, orgId, "rafael@exemplo.com", "usuario");
  await ctx.db.update(schema.user).set({ name: "Rafael" }).where(eq(schema.user.id, rafael.userId));
  await schema.withOrg(ctx.db, orgId, async (tx) => {
    const pipeline = await schema.seedPipelineRa15(tx, orgId);
    await tx.insert(schema.agents).values({
      organizationId: orgId,
      name: "Ana",
      pipelineId: pipeline.id,
      stageMap: { qualificado: "qualificado" },
    });
    const [conn] = await tx
      .insert(schema.whatsappConnections)
      .values({ organizationId: orgId, instanceName: "nexo-dev", status: "connected" })
      .returning();
    const [contact] = await tx
      .insert(schema.contacts)
      .values({ organizationId: orgId, name: "Joana Lima", phone: "+5551996233390" })
      .returning();
    const [conv] = await tx
      .insert(schema.conversations)
      .values({
        organizationId: orgId,
        contactId: contact?.id ?? "",
        connectionId: conn?.id ?? "",
        aiHandling: true,
      })
      .returning();
    const stage = (
      await tx.select().from(schema.stages).where(eq(schema.stages.pipelineId, pipeline.id))
    ).find((s) => s.key === "qualificado");
    const [deal] = await tx
      .insert(schema.deals)
      .values({
        organizationId: orgId,
        pipelineId: pipeline.id,
        stageId: stage?.id ?? "",
        contactId: contact?.id ?? "",
        conversationId: conv?.id ?? null,
        title: "Joana Lima",
        origin: "agent",
        agentUpdatedAt: new Date(),
      })
      .returning();
    conversationId = conv?.id ?? "";
    contactId = contact?.id ?? "";
    dealId = deal?.id ?? "";
  });
}, 120_000);
afterAll(() => ctx.close());

const post = (url: string, payload?: unknown, cookie = rafael.cookie) =>
  ctx.app.inject({
    method: "POST",
    url,
    headers: { cookie },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
const takeover = () => post(`/api/org/conversations/${conversationId}/takeover`);
const handback = () => post(`/api/org/conversations/${conversationId}/handback`);
const sendText = () =>
  post(`/api/org/conversations/${conversationId}/messages`, { text: "Oi, aqui é o Rafael" });
const conversationRow = async () =>
  (
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.conversations).where(eq(schema.conversations.id, conversationId)),
    )
  )[0];
const timelineTexts = async () => {
  const res = await ctx.app.inject({
    method: "GET",
    url: `/api/org/contacts/${contactId}/timeline?type=sistema`,
    headers: { cookie: rafael.cookie },
  });
  return (res.json() as { author: { name?: string }; data: { text: string } }[]).map(
    (e) => `${e.author.name} ${e.data.text}`,
  );
};

describe("assumir conversa", () => {
  it("com a Ana atendendo: passa para quem clicou, libera o compositor e registra na linha do tempo", async () => {
    expect((await sendText()).json()).toEqual({ error: "ai_handling" });

    const res = await takeover();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: conversationId,
      aiHandling: false,
      aiPaused: true,
      assignedTo: { id: rafael.userId, name: "Rafael" },
    });
    expect(await conversationRow()).toMatchObject({
      aiHandling: false,
      aiPaused: true,
      assignedTo: rafael.userId,
    });
    expect(published).toContainEqual({ type: "conversation.updated", conversationId });
    expect(await timelineTexts()).toEqual(["Rafael assumiu a conversa"]);
    expect((await sendText()).statusCode).toBe(201);
  });

  it("sem a Ana atendendo → 409 not_ai_handling", async () => {
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.update(schema.conversations).set({ aiHandling: false }),
    );
    const res = await takeover();
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "not_ai_handling" });
  });

  it("conversa inexistente → 404", async () => {
    const res = await post("/api/org/conversations/00000000-0000-0000-0000-000000000000/takeover");
    expect(res.statusCode).toBe(404);
  });
});

describe("devolver para a Ana", () => {
  it("a Ana volta a atender, o compositor trava e a linha do tempo registra", async () => {
    await takeover();
    published.length = 0;
    const res = await handback();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ aiHandling: true, aiPaused: false });
    expect(await conversationRow()).toMatchObject({ aiHandling: true, aiPaused: false });
    expect(published).toContainEqual({ type: "conversation.updated", conversationId });
    expect(await timelineTexts()).toEqual([
      "Rafael devolveu a conversa para a Ana",
      "Rafael assumiu a conversa",
    ]);
    expect((await sendText()).json()).toEqual({ error: "ai_handling" });
  });

  it("card já fora do atendimento da Ana (bastão ativo) → volta sem a Ana conduzir", async () => {
    await takeover();
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .update(schema.deals)
        .set({
          handoff: { ativo: true, tipo: null, motivo: "preço", destino: "Recepção", desde: null },
        })
        .where(eq(schema.deals.id, dealId)),
    );
    const res = await handback();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ aiHandling: false, aiPaused: false });
  });

  it("sem ter assumido → 409 not_paused", async () => {
    const res = await handback();
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "not_paused" });
  });
});
