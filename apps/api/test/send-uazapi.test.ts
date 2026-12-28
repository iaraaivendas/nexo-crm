import { randomUUID } from "node:crypto";
import * as schema from "@nexo/db";
import type { EvolutionClient, MediaToSend } from "@nexo/evolution";
import { type UazapiClient, UazapiError, type UazapiMedia } from "@nexo/uazapi";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createOutgoingMessage, deliverMessage, type OutgoingFile } from "../src/inbox/deliver.ts";
import { assertTestRecipient, testLockLogLine, uazapiRecipient } from "../src/whatsapp/sender.ts";
import { createTestApp, seedOrganization, type TestContext, testConfig } from "./helpers.ts";

const TOKEN = "TOKEN-SECRETO-DA-INSTANCIA";

type UazapiCall =
  | { op: "sendText"; token: string; number: string; text: string }
  | { op: "sendMedia"; token: string; number: string; media: UazapiMedia };
type EvolutionCall =
  | { op: "sendText"; instance: string; to: string; text: string }
  | { op: "sendMedia"; instance: string; to: string; media: MediaToSend };

const uazapiCalls: UazapiCall[] = [];
const evolutionCalls: EvolutionCall[] = [];
/** O que o próximo envio da Uazapi deve lançar (uma vez). */
let uazapiFailWith: unknown = null;

function maybeFail() {
  if (uazapiFailWith === null) return;
  const error = uazapiFailWith;
  uazapiFailWith = null;
  throw error;
}

const fakeMessageId = () => `3EB0${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;

const fakeUazapi = {
  async sendText(token: string, number: string, text: string) {
    uazapiCalls.push({ op: "sendText", token, number, text });
    maybeFail();
    return { waMessageId: fakeMessageId() };
  },
  async sendMedia(token: string, number: string, media: UazapiMedia) {
    uazapiCalls.push({ op: "sendMedia", token, number, media });
    maybeFail();
    return { waMessageId: fakeMessageId() };
  },
} as unknown as UazapiClient;

const fakeEvolution = {
  async sendText(instance: string, to: string, text: string) {
    evolutionCalls.push({ op: "sendText", instance, to, text });
    return { waMessageId: `EVO-${randomUUID()}` };
  },
  async sendMedia(instance: string, to: string, media: MediaToSend) {
    evolutionCalls.push({ op: "sendMedia", instance, to, media });
    return { waMessageId: `EVO-${randomUUID()}` };
  },
} as unknown as EvolutionClient;

let ctx: TestContext;

beforeEach(() => {
  uazapiCalls.length = 0;
  evolutionCalls.length = 0;
  uazapiFailWith = null;
});
afterAll(() => ctx?.close());

interface Seeded {
  orgId: string;
  userId: string;
  conversation: typeof schema.conversations.$inferSelect;
}

async function setup(
  opts: {
    provider?: schema.WhatsappProvider;
    phone?: string | null;
    waJid?: string | null;
    allowlist?: string[];
    token?: string | null;
    uazapi?: UazapiClient | null;
  } = {},
): Promise<Seeded> {
  const { provider = "uazapi", allowlist = [], token = TOKEN } = opts;
  const phone = opts.phone === undefined ? "+5551900000001" : opts.phone;
  if (ctx) await ctx.close();
  ctx = await createTestApp({
    evolution: fakeEvolution,
    uazapi: opts.uazapi === undefined ? fakeUazapi : opts.uazapi,
    config: { ...testConfig, whatsappTestAllowlist: allowlist },
  });
  const org = await seedOrganization(ctx.db, { plan: "premium" });
  const conversation = await schema.withOrg(ctx.db, org.id, async (tx) => {
    const [conn] = await tx
      .insert(schema.whatsappConnections)
      .values({
        organizationId: org.id,
        instanceName: `nexo-${provider}`,
        provider,
        status: "connected",
        credentialsEncrypted:
          token && provider !== "evolution" ? ctx.app.cipher.encrypt(token) : null,
      })
      .returning();
    const [contact] = await tx
      .insert(schema.contacts)
      .values({
        organizationId: org.id,
        name: "Paciente Teste",
        phone,
        waJid: opts.waJid ?? null,
        origin: "whatsapp",
      })
      .returning();
    if (!conn || !contact) throw new Error("sem conexão ou contato");
    const [conv] = await tx
      .insert(schema.conversations)
      .values({ organizationId: org.id, connectionId: conn.id, contactId: contact.id })
      .returning();
    if (!conv) throw new Error("sem conversa");
    return conv;
  });
  return { orgId: org.id, userId: randomUUID(), conversation };
}

/** Grava como `enviando` e entrega, como a rota faz. Devolve a linha final. */
async function send(s: Seeded, input: { text?: string; file?: OutgoingFile } = {}) {
  const created = await createOutgoingMessage(ctx.app, {
    organizationId: s.orgId,
    conversation: s.conversation,
    userId: s.userId,
    text: input.text ?? null,
    file: input.file,
  });
  return deliverMessage(ctx.app, s.orgId, created.id);
}

describe("envio pela Uazapi", () => {
  it("texto para conversa Uazapi sai com o token da conexão e o número em dígitos", async () => {
    const s = await setup({ phone: "+55 (51) 90000-0001" });
    const row = await send(s, { text: "Olá, tudo bem?" });

    expect(uazapiCalls).toEqual([
      { op: "sendText", token: TOKEN, number: "5551900000001", text: "Olá, tudo bem?" },
    ]);
    expect(evolutionCalls).toHaveLength(0);
    expect(row.status).toBe("enviada");
    expect(row.error).toBeNull();
    // O id guardado é o messageid puro: é por ele que o worker casa o eco e os recibos.
    expect(row.waMessageId).toMatch(/^3EB0[0-9A-F]{12}$/);
  });

  it("áudio ogg sai como ptt e documento leva o nome", async () => {
    const s = await setup();
    await send(s, {
      file: { body: Buffer.from("OggS-voz"), mimetype: "audio/ogg", fileName: "voz.ogg" },
    });
    await send(s, {
      file: { body: Buffer.from("ID3-musica"), mimetype: "audio/mpeg", fileName: "musica.mp3" },
    });
    await send(s, {
      text: "Segue o contrato",
      file: {
        body: Buffer.from("%PDF-contrato"),
        mimetype: "application/pdf",
        fileName: "contrato.pdf",
      },
    });

    const media = uazapiCalls.map((c) => (c.op === "sendMedia" ? c.media : null));
    expect(media[0]).toMatchObject({ type: "ptt", mimetype: "audio/ogg" });
    expect(media[1]).toMatchObject({ type: "audio", mimetype: "audio/mpeg" });
    expect(media[2]).toMatchObject({
      type: "document",
      mimetype: "application/pdf",
      fileName: "contrato.pdf",
      caption: "Segue o contrato",
      base64: Buffer.from("%PDF-contrato").toString("base64"),
    });
    for (const call of uazapiCalls) {
      expect(call).toMatchObject({ token: TOKEN, number: "5551900000001" });
    }
  });

  it("arquivo acima de 24 MB falha sem chamar a Uazapi", async () => {
    const s = await setup();
    const row = await send(s, {
      file: {
        body: Buffer.alloc(24 * 1024 * 1024 + 1, 1),
        mimetype: "video/mp4",
        fileName: "grande.mp4",
      },
    });

    expect(row.status).toBe("falhou");
    expect(row.error).toBe("Arquivo acima de 24 MB para o WhatsApp");
    expect(uazapiCalls).toHaveLength(0);
  });

  it("contato só com @lid envia para o @lid", async () => {
    const s = await setup({ phone: null, waJid: "98765432101234@lid" });
    const row = await send(s, { text: "Oi" });

    expect(uazapiCalls).toEqual([
      { op: "sendText", token: TOKEN, number: "98765432101234@lid", text: "Oi" },
    ]);
    expect(row.status).toBe("enviada");
  });

  it("conversa Evolution continua saindo pela Evolution", async () => {
    const s = await setup({ provider: "evolution" });
    const row = await send(s, { text: "Olá pela Evolution" });

    expect(evolutionCalls).toEqual([
      {
        op: "sendText",
        instance: "nexo-evolution",
        to: "+5551900000001",
        text: "Olá pela Evolution",
      },
    ]);
    expect(uazapiCalls).toHaveLength(0);
    expect(row.status).toBe("enviada");
    expect(row.waMessageId).toMatch(/^EVO-/);
  });
});

describe("trava de número de teste", () => {
  it("número fora da lista de teste não sai e fica falhou", async () => {
    const s = await setup({ allowlist: ["5551999999999"] });
    const row = await send(s, { text: "Não deveria sair" });

    expect(row.status).toBe("falhou");
    expect(row.error).toBe("Envio bloqueado: número fora da lista de teste");
    expect(uazapiCalls).toHaveLength(0);
    expect(evolutionCalls).toHaveLength(0);
  });

  it("número da lista de teste sai normalmente", async () => {
    const s = await setup({ phone: "+55 51 90000-0001", allowlist: ["5551900000001"] });
    const row = await send(s, { text: "Pode sair" });

    expect(row.status).toBe("enviada");
    expect(uazapiCalls).toEqual([
      { op: "sendText", token: TOKEN, number: "5551900000001", text: "Pode sair" },
    ]);
  });

  it("a trava vale também para a Evolution", async () => {
    const s = await setup({ provider: "evolution", allowlist: ["5551999999999"] });
    const row = await send(s, { text: "Não deveria sair" });

    expect(row.status).toBe("falhou");
    expect(row.error).toBe("Envio bloqueado: número fora da lista de teste");
    expect(evolutionCalls).toHaveLength(0);
  });

  it("com lista preenchida, contato só com @lid não sai", async () => {
    const s = await setup({
      phone: null,
      waJid: "98765432101234@lid",
      allowlist: ["5551900000001"],
    });
    const row = await send(s, { text: "Não deveria sair" });

    expect(row.status).toBe("falhou");
    expect(uazapiCalls).toHaveLength(0);
  });

  it("assertTestRecipient: lista vazia não restringe; lista cheia compara só os dígitos", () => {
    expect(() => assertTestRecipient([], "5599999999999")).not.toThrow();
    expect(() => assertTestRecipient([], "123@lid")).not.toThrow();

    const list = ["5551900000001"];
    expect(() => assertTestRecipient(list, "+55 (51) 90000-0001")).not.toThrow();
    expect(() => assertTestRecipient(list, "5551900000001@s.whatsapp.net")).not.toThrow();
    expect(() => assertTestRecipient(list, "5551900000002")).toThrow(
      "Envio bloqueado: número fora da lista de teste",
    );
    // Sufixo a mais ou a menos não vale: é igualdade, não "termina com".
    expect(() => assertTestRecipient(list, "555190000000")).toThrow(/bloqueado/);
    expect(() => assertTestRecipient(list, "55551900000001")).toThrow(/bloqueado/);
    // Qualquer JID que não seja @s.whatsapp.net conta como fora, mesmo com os mesmos dígitos.
    expect(() => assertTestRecipient(list, "5551900000001@lid")).toThrow(/bloqueado/);
    expect(() => assertTestRecipient(list, "5551900000001-1700000000@g.us")).toThrow(/bloqueado/);
  });

  it("testLockLogLine: diz se a trava está ligada e quantos números tem, sem mostrar os números", () => {
    expect(testLockLogLine([])).toBe("trava de teste: desligada");
    const list = ["5551900000001", "5511988887777"];
    const line = testLockLogLine(list);
    expect(line).toBe("trava de teste: ligada (2 números)");
    for (const number of list) expect(line).not.toContain(number);
  });

  it("uazapiRecipient: telefone vira dígitos e qualquer JID fica como está", () => {
    expect(uazapiRecipient("+55 (11) 98888-7777")).toBe("5511988887777");
    expect(uazapiRecipient("5511988887777@s.whatsapp.net")).toBe("5511988887777@s.whatsapp.net");
    expect(uazapiRecipient("98765432101234@lid")).toBe("98765432101234@lid");
  });
});

describe("falhas do envio pela Uazapi", () => {
  it("erro TIMELOCK vira texto claro e sem token", async () => {
    const s = await setup();
    // A mensagem do erro leva o token de propósito: o texto da tela nunca pode repetir a mensagem.
    uazapiFailWith = new UazapiError(
      403,
      "WHATSAPP_REACHOUT_TIMELOCK",
      { error_key: "WHATSAPP_REACHOUT_TIMELOCK" },
      `bloqueado (token ${TOKEN})`,
    );
    const row = await send(s, { text: "Oi" });

    expect(row.status).toBe("falhou");
    expect(row.error).toBe("O WhatsApp bloqueou por um tempo novas conversas neste número.");
    expect(JSON.stringify(row)).not.toContain(TOKEN);
  });

  it.each([
    [429, null, "Muitos envios seguidos. Tente de novo em instantes."],
    [401, null, "Conexão da Orkesio recusada. Avise a I.Ara."],
    [500, null, "Não foi possível enviar pelo WhatsApp."],
    [0, null, "Não foi possível enviar pelo WhatsApp."],
  ] as const)("UazapiError %s vira texto claro", async (status, code, expected) => {
    const s = await setup();
    uazapiFailWith = new UazapiError(status, code, null, `falhou com ${TOKEN}`);
    const row = await send(s, { text: "Oi" });

    expect(row.status).toBe("falhou");
    expect(row.error).toBe(expected);
  });

  it("erro de rede cru (fetch failed) vira o texto geral, sem a mensagem original", async () => {
    const s = await setup();
    uazapiFailWith = new TypeError(`fetch failed (${TOKEN})`);
    const row = await send(s, { text: "Oi" });

    expect(row.status).toBe("falhou");
    expect(row.error).toBe("Não foi possível enviar pelo WhatsApp.");
  });

  it("sem cliente da Uazapi, sem token ou com token ilegível a conversa falha com aviso claro", async () => {
    const noClient = await setup({ uazapi: null });
    expect((await send(noClient, { text: "Oi" })).error).toBe(
      "Orkesio não configurada para esta conexão",
    );

    const noToken = await setup({ token: null });
    expect((await send(noToken, { text: "Oi" })).error).toBe(
      "Orkesio não configurada para esta conexão",
    );

    const unreadable = await setup();
    await schema.withSuperadmin(ctx.db, (tx) =>
      tx.update(schema.whatsappConnections).set({ credentialsEncrypted: "v1:lixo:lixo:lixo" }),
    );
    const row = await send(unreadable, { text: "Oi" });
    expect(row.error).toBe("Orkesio não configurada para esta conexão");
    expect(uazapiCalls).toHaveLength(0);
  });

  it("conexão da API oficial da Meta ainda não envia", async () => {
    const s = await setup({ provider: "meta" });
    const row = await send(s, { text: "Oi" });

    expect(row.status).toBe("falhou");
    expect(row.error).toBe("API oficial da Meta ainda não disponível");
    expect(uazapiCalls).toHaveLength(0);
    expect(evolutionCalls).toHaveLength(0);
  });
});
