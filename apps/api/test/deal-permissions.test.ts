import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, memberSession, seedOrganization, type TestContext } from "./helpers.ts";

/**
 * Decisão do Matheus (14/12/2026): o vendedor edita só os cards em que é o responsável; o
 * gestor e o dono editam todos. No Nexo, "dono e gestor" = papel `admin`; "vendedor" = `usuario`.
 */
let ctx: TestContext;
let orgId: string;
let gestor: { cookie: string; userId: string };
let vendedor: { cookie: string; userId: string };
let colega: { cookie: string; userId: string };
let pipeline: { id: string; stages: { id: string; key: string }[] };
let phoneSeq = 0;

const DEAL_FORBIDDEN = {
  error: "deal_forbidden",
  message: "Só o responsável, o gestor ou o dono editam este card.",
};
const CONTACT_FORBIDDEN = {
  error: "contact_forbidden",
  message: "Só o responsável pelo card, o gestor ou o dono editam este contato.",
};

beforeAll(async () => {
  ctx = await createTestApp();
  orgId = (await seedOrganization(ctx.db, { plan: "profissional" })).id;
  gestor = await memberSession(ctx, orgId, "gestor@exemplo.com", "admin");
  vendedor = await memberSession(ctx, orgId, "vendedor@exemplo.com", "usuario");
  colega = await memberSession(ctx, orgId, "colega@exemplo.com", "usuario");
  const res = await req("POST", "/api/org/pipelines", { name: "Vendas" }, gestor.cookie);
  expect(res.statusCode).toBe(201);
  pipeline = res.json();
}, 120_000);
afterAll(() => ctx.close());

function req(method: "GET" | "POST" | "PATCH", url: string, payload?: unknown, cookie = "") {
  return ctx.app.inject({
    method,
    url,
    headers: { cookie },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

async function seedContact() {
  phoneSeq += 1;
  const [c] = await schema.withOrg(ctx.db, orgId, (tx) =>
    tx
      .insert(schema.contacts)
      .values({ organizationId: orgId, name: "Paciente", phone: `+55519000000${10 + phoneSeq}` })
      .returning(),
  );
  if (!c) throw new Error("sem contato");
  return c;
}

/** Card criado pelo gestor, com o responsável dado. */
async function seedDeal(assignedTo: string | null, contactId?: string) {
  const contact = contactId ?? (await seedContact()).id;
  const res = await req(
    "POST",
    "/api/org/deals",
    { pipelineId: pipeline.id, contactId: contact, assignedTo },
    gestor.cookie,
  );
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string; stageId: string; contact: { id: string } };
}

const dealRow = async (id: string) =>
  (
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.select().from(schema.deals).where(eq(schema.deals.id, id)),
    )
  )[0];

const stage = (key: string) => pipeline.stages.find((s) => s.key === key)?.id;

describe("cards: quem edita", () => {
  it("vendedor edita e move o card em que é o responsável", async () => {
    const deal = await seedDeal(vendedor.userId);
    const edit = await req("PATCH", `/api/org/deals/${deal.id}`, { value: 900 }, vendedor.cookie);
    expect(edit.statusCode).toBe(200);
    const move = await req(
      "PATCH",
      `/api/org/deals/${deal.id}`,
      { stageId: stage("ganho") },
      vendedor.cookie,
    );
    expect(move.statusCode).toBe(200);
    expect(await dealRow(deal.id)).toMatchObject({ value: 900, stageId: stage("ganho") });
  });

  it("vendedor não edita, não move e não toma o card de outra pessoa: 403 com a mensagem", async () => {
    const deal = await seedDeal(colega.userId);
    for (const patch of [
      { value: 900 },
      { stageId: stage("ganho") },
      { assignedTo: vendedor.userId },
      { tags: ["vip"] },
      { fields: { procedimento: "Botox" } },
    ]) {
      const res = await req("PATCH", `/api/org/deals/${deal.id}`, patch, vendedor.cookie);
      expect(res.statusCode, JSON.stringify(patch)).toBe(403);
      expect(res.json()).toEqual(DEAL_FORBIDDEN);
    }
    expect(await dealRow(deal.id)).toMatchObject({
      value: null,
      stageId: deal.stageId,
      assignedTo: colega.userId,
      tags: [],
      fields: {},
    });
  });

  it("card sem responsável: o vendedor só pode se atribuir a ele", async () => {
    const deal = await seedDeal(null);
    for (const patch of [
      { value: 900 },
      { stageId: stage("ganho") },
      { assignedTo: colega.userId },
      { assignedTo: vendedor.userId, value: 900 },
    ]) {
      const res = await req("PATCH", `/api/org/deals/${deal.id}`, patch, vendedor.cookie);
      expect(res.statusCode, JSON.stringify(patch)).toBe(403);
      expect(res.json()).toEqual(DEAL_FORBIDDEN);
    }
    const mine = await req(
      "PATCH",
      `/api/org/deals/${deal.id}`,
      { assignedTo: vendedor.userId },
      vendedor.cookie,
    );
    expect(mine.statusCode).toBe(200);
    expect(mine.json().assignedTo).toMatchObject({ id: vendedor.userId });
    const edit = await req("PATCH", `/api/org/deals/${deal.id}`, { value: 900 }, vendedor.cookie);
    expect(edit.statusCode).toBe(200);
  });

  it("gestor e dono (papel admin) editam e movem qualquer card", async () => {
    const deal = await seedDeal(colega.userId);
    const res = await req(
      "PATCH",
      `/api/org/deals/${deal.id}`,
      { value: 1500, stageId: stage("perdido"), assignedTo: vendedor.userId },
      gestor.cookie,
    );
    expect(res.statusCode).toBe(200);
    expect(await dealRow(deal.id)).toMatchObject({
      value: 1500,
      stageId: stage("perdido"),
      assignedTo: vendedor.userId,
    });
  });

  it("card de outra organização continua 404 (não 403)", async () => {
    const res = await req(
      "PATCH",
      "/api/org/deals/00000000-0000-0000-0000-000000000000",
      { value: 1 },
      vendedor.cookie,
    );
    expect(res.statusCode).toBe(404);
  });
});

describe("contatos: seguem o card mais recente", () => {
  it("vendedor edita o contato sem card ou cujo card mais recente é dele", async () => {
    const solto = await seedContact();
    const a = await req("PATCH", `/api/org/contacts/${solto.id}`, { name: "Ana" }, vendedor.cookie);
    expect(a.statusCode).toBe(200);
    const deal = await seedDeal(vendedor.userId);
    const b = await req(
      "PATCH",
      `/api/org/contacts/${deal.contact.id}`,
      { notes: "prefere à tarde" },
      vendedor.cookie,
    );
    expect(b.statusCode).toBe(200);
  });

  it("vendedor não edita o contato cujo card mais recente é de outra pessoa ou está sem responsável", async () => {
    const antigo = await seedDeal(vendedor.userId);
    // card novo do mesmo contato, agora com a colega: vale o mais recente
    await seedDeal(colega.userId, antigo.contact.id);
    const deOutro = await req(
      "PATCH",
      `/api/org/contacts/${antigo.contact.id}`,
      { name: "Outro nome" },
      vendedor.cookie,
    );
    expect(deOutro.statusCode).toBe(403);
    expect(deOutro.json()).toEqual(CONTACT_FORBIDDEN);

    const semDono = await seedDeal(null);
    const res = await req(
      "PATCH",
      `/api/org/contacts/${semDono.contact.id}`,
      { name: "Outro nome" },
      vendedor.cookie,
    );
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual(CONTACT_FORBIDDEN);
  });

  it("gestor edita qualquer contato", async () => {
    const deal = await seedDeal(colega.userId);
    const res = await req(
      "PATCH",
      `/api/org/contacts/${deal.contact.id}`,
      { name: "Nome do gestor" },
      gestor.cookie,
    );
    expect(res.statusCode).toBe(200);
  });
});
