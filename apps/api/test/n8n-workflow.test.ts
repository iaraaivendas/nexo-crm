import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createDb } from "@nexo/db";
import { TEST_DATABASE_URL } from "@nexo/db/test";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * O workflow do n8n (docs/n8n) que o Matheus importa: confere a forma (inativo, sem credencial,
 * Header Auth, 200 só depois de gravar) e roda o SQL dele num Postgres local, em tabelas que
 * imitam as da Ana. Nada aqui fala com o servidor da Ana.
 */
const DOCS = resolve(import.meta.dirname, "../../../docs/n8n");
const workflow = JSON.parse(readFileSync(resolve(DOCS, "nexo-assumir-cala-ana.json"), "utf8")) as {
  active: boolean;
  nodes: {
    name: string;
    type: string;
    parameters: Record<string, unknown>;
    credentials?: unknown;
  }[];
  connections: Record<string, { main: { node: string }[][] }>;
};
const node = (type: string) => workflow.nodes.filter((n) => n.type === `n8n-nodes-base.${type}`);
const query = String(node("postgres")[0]?.parameters.query ?? "");

describe("forma do workflow", () => {
  it("inativo, sem credencial nem endereço real, com Header Auth", () => {
    expect(workflow.active).toBe(false);
    expect(workflow.nodes.every((n) => n.credentials === undefined)).toBe(true);
    const text = JSON.stringify(workflow);
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toMatch(/\d{12,13}/);
    const [hook] = node("webhook");
    expect(hook?.parameters).toMatchObject({
      httpMethod: "POST",
      authentication: "headerAuth",
      responseMode: "responseNode",
    });
  });

  it("SQL com parâmetros, nunca valor colado no texto", () => {
    expect(query).toContain("$1::uuid");
    expect(query).not.toContain("{{");
    expect(node("postgres")[0]?.parameters.options).toEqual({
      queryReplacement: "={{ [$json.event_id, $json.evento, $json.em, $json.telefone] }}",
    });
  });

  it("responde 200 só depois do Postgres; teste e inválido não gravam", () => {
    const next = (name: string) => workflow.connections[name]?.main.map((o) => o[0]?.node);
    expect(next("Gravar no estado_lead")).toEqual(["Responder 200"]);
    expect(next("Aviso válido?")).toEqual(["É teste?", "Responder 400"]);
    expect(next("É teste?")).toEqual(["Responder teste", "Gravar no estado_lead"]);
  });
});

describe("validação do aviso (nó de código)", () => {
  const code = String(node("code")[0]?.parameters.jsCode ?? "");
  const run = (body: unknown) =>
    (
      new Function("$input", code)({ first: () => ({ json: { body } }) }) as {
        json: Record<string, unknown>;
      }[]
    )[0]?.json;
  const ok = {
    event_id: randomUUID(),
    evento: "conversa.assumida",
    telefone: "+5551900000001",
    em: new Date().toISOString(),
  };

  it("aviso certo passa, com o telefone só em dígitos", () => {
    expect(run(ok)).toMatchObject({ valido: true, teste: false, telefone: "5551900000001" });
  });

  it("teste passa sem telefone e não grava", () => {
    expect(run({ ...ok, evento: "teste", telefone: null })).toMatchObject({
      valido: true,
      teste: true,
    });
  });

  it.each([
    [{ ...ok, event_id: "x" }, "event_id"],
    [{ ...ok, evento: "apagar" }, "evento"],
    [{ ...ok, em: "ontem" }, "em"],
    [{ ...ok, telefone: "123" }, "telefone"],
  ])("inválido volta com o campo: %o", (body, campo) => {
    expect(run(body)).toMatchObject({ valido: false, erros: [campo] });
  });
});

describe("SQL do workflow numa cópia das tabelas da Ana", () => {
  const schemaName = `ana_simulada_${randomUUID().slice(0, 8)}`;
  const pool = createDb(TEST_DATABASE_URL, { max: 1 }).$client;
  const connect = () => pool.connect();
  let client: Awaited<ReturnType<typeof connect>>;
  const SILENT = ["atendimento_humano", "handoff", "aguardando_confirmacao_lucas"];

  beforeAll(async () => {
    client = await connect();
    await client.query(`create schema ${schemaName}`);
    await client.query(`set search_path to ${schemaName}`);
    await client.query(`
      create table estado_lead (
        telefone text primary key,
        status_funil text,
        atualizado_em timestamptz,
        nome text
      );
      create table mensagens (telefone text, autor text, texto text, criado_em timestamptz);
    `);
    await client.query(readFileSync(resolve(DOCS, "nexo-assumir-tabela.sql"), "utf8"));
  });
  afterAll(async () => {
    await client.query(`drop schema ${schemaName} cascade`);
    client.release();
    await pool.end();
  });
  beforeEach(async () => {
    await client.query(
      "delete from estado_lead; delete from mensagens; delete from nexo_avisos_assumir",
    );
  });

  const send = async (
    evento: string,
    telefone: string,
    em = new Date(),
    eventId = randomUUID(),
  ) => {
    const { rows } = await client.query(query, [eventId, evento, em.toISOString(), telefone]);
    return { ...(rows[0] as { aplicado: number; assumidos: number; devolvidos: number }), eventId };
  };
  const lead = async (telefone: string) =>
    (
      await client.query(
        "select status_funil, atualizado_em from estado_lead where telefone = $1",
        [telefone],
      )
    ).rows[0] as { status_funil: string; atualizado_em: Date } | undefined;
  const hoursAgo = (d: Date | undefined) => (Date.now() - (d?.getTime() ?? 0)) / 3_600_000;

  it("assumir grava atendimento_humano e atualizado_em agora, no formato sem o nono dígito que já existe", async () => {
    await client.query(
      "insert into estado_lead values ('555100000001', 'qualificado', now() - interval '3 days', 'Paciente')",
    );
    const r = await send("conversa.assumida", "5551900000001");
    expect(r).toMatchObject({ aplicado: 1, assumidos: 1 });
    const row = await lead("555100000001");
    expect(row?.status_funil).toBe("atendimento_humano");
    expect(hoursAgo(row?.atualizado_em)).toBeLessThan(0.01);
    expect(await lead("5551900000001")).toBeUndefined();
  });

  it("assumir usa o formato das mensagens quando o lead ainda não está no estado_lead", async () => {
    await client.query("insert into mensagens values ('555100000002', 'lead', 'Oi', now())");
    await send("conversa.assumida", "+55 (51) 90000-0002");
    expect((await lead("555100000002"))?.status_funil).toBe("atendimento_humano");
  });

  it("assumir sem histórico cria o estado com o nono dígito", async () => {
    await send("conversa.assumida", "5551900000003");
    expect((await lead("5551900000003"))?.status_funil).toBe("atendimento_humano");
  });

  it.each(SILENT)("devolver quem está em %s recua para além das 48 h", async (status) => {
    await client.query("insert into estado_lead values ('5551900000004', $1, now(), null)", [
      status,
    ]);
    const r = await send("conversa.devolvida", "5551900000004");
    expect(r.devolvidos).toBe(1);
    const row = await lead("5551900000004");
    expect(row?.status_funil).toBe(status);
    expect(hoursAgo(row?.atualizado_em)).toBeGreaterThan(48);
  });

  it("devolver não mexe em quem não está em silêncio", async () => {
    await client.query(
      "insert into estado_lead values ('5551900000005', 'qualificado', now(), null)",
    );
    const before = await lead("5551900000005");
    const r = await send("conversa.devolvida", "5551900000005");
    expect(r.devolvidos).toBe(0);
    expect(await lead("5551900000005")).toEqual(before);
  });

  it("event_id repetido não muda nada", async () => {
    const first = await send("conversa.assumida", "5551900000006");
    await client.query(
      "update estado_lead set atualizado_em = now() - interval '10 hours' where telefone = '5551900000006'",
    );
    const before = await lead("5551900000006");
    const again = await send("conversa.assumida", "5551900000006", new Date(), first.eventId);
    expect(again).toMatchObject({ aplicado: 0, assumidos: 0 });
    expect(await lead("5551900000006")).toEqual(before);
  });

  it("aviso com em mais antigo que o último aplicado é ignorado", async () => {
    const now = Date.now();
    await send("conversa.assumida", "5551900000007", new Date(now));
    // devolução feita antes do assumir, que chegou atrasada
    const late = await send("conversa.devolvida", "5551900000007", new Date(now - 60_000));
    expect(late).toMatchObject({ aplicado: 0, devolvidos: 0 });
    expect(hoursAgo((await lead("5551900000007"))?.atualizado_em)).toBeLessThan(0.01);
  });

  it("renovação (outro event_id, em mais novo) renova o silêncio", async () => {
    const now = Date.now();
    await send("conversa.assumida", "5551900000008", new Date(now - 24 * 3_600_000));
    await client.query(
      "update estado_lead set atualizado_em = now() - interval '24 hours' where telefone = '5551900000008'",
    );
    const r = await send("conversa.assumida", "5551900000008", new Date(now));
    expect(r.assumidos).toBe(1);
    expect(hoursAgo((await lead("5551900000008"))?.atualizado_em)).toBeLessThan(0.01);
  });
});
