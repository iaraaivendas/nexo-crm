import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, memberSession, seedOrganization, type TestContext } from "./helpers.ts";

let ctx: TestContext;
let orgId: string;
let me: { cookie: string; userId: string };
let contactId: string;

async function seedContact(org: string, name: string, phone: string) {
  const [c] = await schema.withOrg(ctx.db, org, (tx) =>
    tx
      .insert(schema.contacts)
      .values({ organizationId: org, name, phone, origin: "whatsapp", tags: ["botox"] })
      .returning(),
  );
  if (!c) throw new Error("sem contato");
  return c;
}

beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp();
  orgId = (await seedOrganization(ctx.db)).id;
  me = await memberSession(ctx, orgId, "eu@exemplo.com", "usuario");
  contactId = (await seedContact(orgId, "Paciente Teste", "+5551900000001")).id;
});
afterAll(() => ctx.close());

const patch = (id: string, payload: unknown) =>
  ctx.app.inject({
    method: "PATCH",
    url: `/api/org/contacts/${id}`,
    headers: { cookie: me.cookie },
    payload: payload as Record<string, unknown>,
  });

describe("ficha do contato", () => {
  it("GET devolve a ficha com a conversa mais recente", async () => {
    const [conn] = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx
        .insert(schema.whatsappConnections)
        .values({ organizationId: orgId, instanceName: "nexo-dev", status: "connected" })
        .returning(),
    );
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.insert(schema.conversations).values({
        organizationId: orgId,
        connectionId: conn?.id,
        contactId,
        assignedTo: me.userId,
        lastMessageAt: new Date("2026-12-07T15:00:00Z"),
        lastMessagePreview: "Oi",
      }),
    );
    const res = await ctx.app.inject({
      method: "GET",
      url: `/api/org/contacts/${contactId}`,
      headers: { cookie: me.cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: contactId,
      name: "Paciente Teste",
      phone: "+5551900000001",
      email: null,
      origin: "whatsapp",
      tags: ["botox"],
      notes: null,
      fields: {},
      lastMessageAt: "2026-12-07T15:00:00.000Z",
      deal: null,
      ai: null,
      appointments: [],
      conversation: {
        status: "aberta",
        assignedTo: { id: me.userId, name: "Pessoa Teste" },
        lastMessageAt: "2026-12-07T15:00:00.000Z",
        lastMessageText: "Oi",
      },
    });
  });

  it("PATCH de tags grava edição na linha do tempo e devolve a ficha", async () => {
    const res = await patch(contactId, { tags: ["botox", "retorno"], notes: "Prefere manhã" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ tags: ["botox", "retorno"], notes: "Prefere manhã" });
    const timeline = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.timelineEvents),
    );
    expect(timeline).toHaveLength(1);
    expect(timeline[0]).toMatchObject({
      type: "edicao",
      contactId,
      author: `user:${me.userId}`,
      data: { fields: ["tags", "notes"] },
    });
  });

  it("PATCH sem mudança real não grava linha do tempo", async () => {
    await patch(contactId, { name: "Paciente Teste" });
    const timeline = await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.timelineEvents),
    );
    expect(timeline).toHaveLength(0);
  });

  it("PATCH de campos do módulo IA junta com os existentes", async () => {
    await patch(contactId, { fields: { procedimento: "Botox" } });
    const res = await patch(contactId, { fields: { temperatura: "quente" } });
    expect(res.json().fields).toEqual({ procedimento: "Botox", temperatura: "quente" });
  });

  it("PATCH de contato de outra organização → 404", async () => {
    const other = await seedOrganization(ctx.db);
    const foreign = await seedContact(other.id, "Alheio", "+5551900000009");
    expect((await patch(foreign.id, { name: "Invasão" })).statusCode).toBe(404);
    const [still] = await schema.withSuperadmin(ctx.db, (tx) =>
      tx.select().from(schema.contacts).where(eq(schema.contacts.id, foreign.id)),
    );
    expect(still?.name).toBe("Alheio");
  });

  it("PATCH com nome vazio ou e-mail inválido → 422", async () => {
    expect((await patch(contactId, { name: " " })).statusCode).toBe(422);
    expect((await patch(contactId, { email: "não-é-email" })).statusCode).toBe(422);
  });
});
