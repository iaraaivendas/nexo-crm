import * as schema from "@nexo/db";
import { asc } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import {
  createTestApp,
  memberSession,
  seedOrganization,
  type TestContext,
  testConfig,
} from "./helpers.ts";

let ctx: TestContext;
let orgId: string;
let admin: { cookie: string; userId: string };

const MAPPING = {
  name: "nome",
  phone: "telefone",
  email: "email",
  tags: "tags",
  origin: "origem",
  notes: "observacoes",
};

// Dados fictícios. A linha 2 repete o contato cadastrado à mão (sem o nono dígito), a 3 o
// contato da carga da Ana, a 4 é nova, e as últimas são recusadas.
const CSV = [
  "nome;telefone;email;tags;origem;observacoes",
  "Outro Nome;(51) 9000-0001;manual@exemplo.com;vip, botox;indicacao;quer horário à tarde",
  "Carla Teste;5551990000002;;retorno;;",
  "Nova Pessoa;+55 51 99000-0003;nova@exemplo.com;;instagram;",
  "Sem Fone;;x@exemplo.com;;;",
  "Fone Ruim;123;;;;",
  "Repetida;51990000003;;;;",
  "Email Ruim;51990000004;nao-e-email;;;",
].join("\n");

beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp();
  orgId = (await seedOrganization(ctx.db)).id;
  admin = await memberSession(ctx, orgId, "admin@exemplo.com", "admin");
});
afterAll(() => ctx.close());

const post = (path: string, payload: unknown, cookie = admin.cookie, app = ctx.app) =>
  app.inject({
    method: "POST",
    url: `/api/org/imports/contacts${path}`,
    headers: { cookie },
    payload: payload as Record<string, unknown>,
  });

async function seedExisting() {
  // Cadastrado à mão, pela mesma rota da tela de Contatos.
  const manual = await ctx.app.inject({
    method: "POST",
    url: "/api/org/contacts",
    headers: { cookie: admin.cookie },
    payload: { name: "Paciente Manual", phone: "51990000001", tags: ["botox"] },
  });
  expect(manual.statusCode).toBe(201);
  // Como a carga da Ana grava (apps/worker/src/agent/apply-lead-event.ts): origem "agent".
  await schema.withOrg(ctx.db, orgId, (tx) =>
    tx.insert(schema.contacts).values({
      organizationId: orgId,
      name: "Carla Teste",
      phone: "+5551990000002",
      origin: "agent",
      tags: ["retorno"],
    }),
  );
}

const contactsOf = (org: string) =>
  schema.withOrg(ctx.db, org, (tx) =>
    tx.select().from(schema.contacts).orderBy(asc(schema.contacts.phone)),
  );

describe("importação de contatos: prévia", () => {
  it("classifica cada linha com o motivo e não grava nada", async () => {
    await seedExisting();
    const res = await post("/preview", { content: CSV, mapping: MAPPING });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.totals).toEqual({ criar: 1, atualizar: 1, igual: 1, recusar: 4 });
    expect(body.rows).toEqual([
      {
        line: 2,
        action: "atualizar",
        name: "Paciente Manual",
        phone: "+5551990000001",
        changes: ["e-mail", "tags", "origem", "observações"],
      },
      { line: 3, action: "igual", name: "Carla Teste", phone: "+5551990000002" },
      { line: 4, action: "criar", name: "Nova Pessoa", phone: "+5551990000003" },
      { line: 5, action: "recusar", reason: "Sem telefone" },
      { line: 6, action: "recusar", reason: "Telefone inválido" },
      { line: 7, action: "recusar", reason: "Telefone repetido (linha 4)" },
      { line: 8, action: "recusar", reason: "E-mail inválido" },
    ]);
    expect(await contactsOf(orgId)).toHaveLength(2);
  });

  it("coluna que não existe no arquivo ou sem a coluna de telefone: 422", async () => {
    const missing = await post("/preview", { content: CSV, mapping: { phone: "fone" } });
    expect(missing.statusCode).toBe(422);
    const noPhone = await post("/preview", { content: CSV, mapping: { name: "nome" } });
    expect(noPhone.statusCode).toBe(422);
  });
});

describe("importação de contatos: confirmar", () => {
  it("cria e completa sem sobrescrever, junta as tags e nunca presume opt-in", async () => {
    await seedExisting();
    const res = await post("", { content: CSV, mapping: MAPPING });
    expect(res.statusCode).toBe(200);
    expect(res.json().totals).toEqual({ criar: 1, atualizar: 1, igual: 1, recusar: 4 });

    const rows = await contactsOf(orgId);
    expect(rows).toHaveLength(3);
    const [manual, carla, nova] = rows;
    expect(manual).toMatchObject({
      name: "Paciente Manual",
      phone: "+5551990000001",
      email: "manual@exemplo.com",
      tags: ["botox", "vip"],
      origin: "indicacao",
      notes: "quer horário à tarde",
      optIn: null,
    });
    expect(carla).toMatchObject({ name: "Carla Teste", origin: "agent", tags: ["retorno"] });
    expect(nova).toMatchObject({
      name: "Nova Pessoa",
      phone: "+5551990000003",
      email: "nova@exemplo.com",
      origin: "instagram",
      optIn: null,
    });
  });

  it("nunca troca nome, e-mail, origem ou observações que já existem", async () => {
    await schema.withOrg(ctx.db, orgId, (tx) =>
      tx.insert(schema.contacts).values({
        organizationId: orgId,
        name: "Nome Original",
        phone: "+5551990000001",
        email: "original@exemplo.com",
        origin: "whatsapp",
        notes: "nota original",
      }),
    );
    await post("", { content: CSV, mapping: MAPPING });
    const [c] = await contactsOf(orgId);
    expect(c).toMatchObject({
      name: "Nome Original",
      email: "original@exemplo.com",
      origin: "whatsapp",
      notes: "nota original",
      tags: ["vip", "botox"],
    });
  });

  it("contato novo sem origem no arquivo fica com origem importação", async () => {
    const res = await post("", {
      content: "nome,telefone\nSó Nome,51990000009",
      mapping: { name: "nome", phone: "telefone" },
    });
    expect(res.json().totals.criar).toBe(1);
    const [c] = await contactsOf(orgId);
    expect(c).toMatchObject({ name: "Só Nome", phone: "+5551990000009", origin: "importacao" });
  });

  it("sem nome, o contato novo leva o telefone como nome (como no WhatsApp)", async () => {
    await post("", { content: "telefone\n51990000009", mapping: { phone: "telefone" } });
    const [c] = await contactsOf(orgId);
    expect(c?.name).toBe("+5551990000009");
  });

  it("importar o mesmo arquivo duas vezes deixa o banco igual", async () => {
    await seedExisting();
    await post("", { content: CSV, mapping: MAPPING });
    const first = await contactsOf(orgId);
    const again = await post("", { content: CSV, mapping: MAPPING });
    expect(again.json().totals).toEqual({ criar: 0, atualizar: 0, igual: 3, recusar: 4 });
    expect(await contactsOf(orgId)).toEqual(first);
  });
});

describe("importação de contatos: quem pode", () => {
  it("usuário que não é admin recebe 403 na prévia e na confirmação", async () => {
    const user = await memberSession(ctx, orgId, "usuario@exemplo.com", "usuario");
    for (const path of ["/preview", ""]) {
      const res = await post(path, { content: CSV, mapping: MAPPING }, user.cookie);
      expect(res.statusCode).toBe(403);
    }
    expect(await contactsOf(orgId)).toHaveLength(0);
  });

  it("outra organização com o mesmo telefone não é tocada", async () => {
    const other = (await seedOrganization(ctx.db)).id;
    await schema.withOrg(ctx.db, other, (tx) =>
      tx.insert(schema.contacts).values({
        organizationId: other,
        name: "Paciente da Outra",
        phone: "+5551990000003",
      }),
    );
    const before = await contactsOf(other);
    const res = await post("", { content: CSV, mapping: MAPPING });
    expect(res.json().totals.criar).toBe(3);
    expect(await contactsOf(other)).toEqual(before);
    expect((await contactsOf(orgId)).map((c) => c.phone)).toContain("+5551990000003");
  });

  it("nenhum nome, telefone ou e-mail do arquivo vai para o log", async () => {
    const logs: string[] = [];
    const logged = await buildApp(
      { db: ctx.db, config: testConfig, sendMail: async () => {}, evolution: null, uazapi: null },
      { logger: { level: "trace", stream: { write: (line: string) => logs.push(line) } } },
    );
    try {
      await post("/preview", { content: CSV, mapping: MAPPING }, admin.cookie, logged);
      const res = await post("", { content: CSV, mapping: MAPPING }, admin.cookie, logged);
      expect(res.statusCode).toBe(200);
      await post("", { content: CSV, mapping: { phone: "fone" } }, admin.cookie, logged);
      const text = logs.join("\n");
      expect(text.length).toBeGreaterThan(0);
      for (const secret of ["Nova Pessoa", "99000-0003", "nova@exemplo.com", "horário à tarde"]) {
        expect(text).not.toContain(secret);
      }
    } finally {
      await logged.close();
    }
  });
});
