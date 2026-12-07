import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, memberSession, seedOrganization, type TestContext } from "./helpers.ts";

let ctx: TestContext;
beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp({ withRealtime: true });
});
afterAll(() => ctx.close());

function nextMessage(ws: WebSocket): Promise<unknown> {
  return new Promise((resolve) =>
    ws.addEventListener("message", (m) => resolve(JSON.parse(String(m.data))), { once: true }),
  );
}

describe("GET /ws", () => {
  it("entrega os eventos da organização ativa e não os de outra", async () => {
    const a = await seedOrganization(ctx.db);
    const b = await seedOrganization(ctx.db);
    const { cookie } = await memberSession(ctx, a.id, "u@a.exemplo.com");

    const ws = (await ctx.app.injectWS("/ws", { headers: { cookie } })) as unknown as WebSocket;
    expect(await nextMessage(ws)).toEqual({ type: "ready" });

    const received = nextMessage(ws);
    await ctx.realtime?.publish(b.id, { type: "contact.updated", contactId: "de-B" });
    await ctx.realtime?.publish(a.id, { type: "contact.updated", contactId: "de-A" });
    expect(await received).toEqual({ type: "contact.updated", contactId: "de-A" });
    ws.close();
  });

  it("sem sessão fecha com 4401", async () => {
    const address = await ctx.app.listen({ port: 0, host: "127.0.0.1" });
    const ws = new WebSocket(`${address.replace("http", "ws")}/ws`);
    const code = await new Promise((resolve) =>
      ws.addEventListener("close", (e) => resolve(e.code), { once: true }),
    );
    expect(code).toBe(4401);
  });
});
