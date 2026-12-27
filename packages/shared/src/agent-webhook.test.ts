import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  agentWebhookPayloadSchema,
  noticePayload,
  postAgentWebhook,
  testPayload,
} from "./agent-webhook.ts";

const SECRET = "nexo_wh_segredo-de-teste-que-nao-pode-vazar";
let server: Server | undefined;
afterEach(() => new Promise<void>((done) => (server ? server.close(() => done()) : done())));

/** n8n falso: devolve `status` e guarda o que recebeu. */
async function fakeN8n(status: number, delayMs = 0) {
  const received: { headers: IncomingHttpHeaders; body: unknown }[] = [];
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
    });
    req.on("end", () => {
      received.push({ headers: req.headers, body: JSON.parse(body || "{}") });
      setTimeout(() => res.writeHead(status).end(), delayMs);
    });
  });
  await new Promise<void>((r) => server?.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/webhook/nexo`, received };
}

const notice = {
  eventId: "4f0c2a8e-1d7b-4a52-9a37-0c1f3b2e9d10",
  action: "assumida" as const,
  phone: "+5551900000001",
  requestedBy: "user-1",
  requestedByName: "Rafael",
  requestedAt: new Date("2026-12-28T12:00:00.000Z"),
  renewal: false,
};

describe("corpo do aviso (contrato de docs/integracao-n8n.md)", () => {
  it("assumida: atendimento_humano true, com quem e quando", () => {
    expect(noticePayload(notice)).toEqual({
      event_id: notice.eventId,
      evento: "conversa.assumida",
      telefone: "+5551900000001",
      atendimento_humano: true,
      por: { id: "user-1", nome: "Rafael" },
      em: "2026-12-28T12:00:00.000Z",
      renovacao: false,
    });
  });

  it("devolvida: atendimento_humano false", () => {
    const body = noticePayload({ ...notice, action: "devolvida" });
    expect(body).toMatchObject({ evento: "conversa.devolvida", atendimento_humano: false });
  });

  it("teste: sem telefone, para o n8n responder sem mexer em contato", () => {
    const body = testPayload(new Date("2026-12-28T12:00:00.000Z"));
    expect(body).toMatchObject({ evento: "teste", telefone: null, atendimento_humano: null });
    expect(agentWebhookPayloadSchema.safeParse(body).success).toBe(true);
  });
});

describe("postAgentWebhook", () => {
  it("2xx: entregue, com Authorization Bearer e JSON", async () => {
    const n8n = await fakeN8n(200);
    const result = await postAgentWebhook({
      url: n8n.url,
      secret: SECRET,
      payload: noticePayload(notice),
    });
    expect(result).toEqual({ ok: true });
    expect(n8n.received[0]?.headers.authorization).toBe(`Bearer ${SECRET}`);
    expect(n8n.received[0]?.headers["content-type"]).toContain("application/json");
    expect(n8n.received[0]?.body).toMatchObject({ evento: "conversa.assumida" });
  });

  it("resposta de erro: não entregue, com o código e sem o segredo nem o endereço", async () => {
    const n8n = await fakeN8n(503);
    const result = await postAgentWebhook({
      url: n8n.url,
      secret: SECRET,
      payload: noticePayload(notice),
    });
    expect(result).toEqual({ ok: false, error: "O n8n respondeu 503." });
  });

  it("redirecionamento não é seguido", async () => {
    const n8n = await fakeN8n(302);
    const result = await postAgentWebhook({
      url: n8n.url,
      secret: SECRET,
      payload: noticePayload(notice),
    });
    expect(result).toEqual({ ok: false, error: "O n8n respondeu 302." });
  });

  it("sem resposta no prazo: não entregue", async () => {
    const n8n = await fakeN8n(200, 500);
    const result = await postAgentWebhook({
      url: n8n.url,
      secret: SECRET,
      payload: noticePayload(notice),
      timeoutMs: 50,
    });
    expect(result).toEqual({ ok: false, error: "O n8n não respondeu a tempo." });
  });

  it("endereço fora do ar: não entregue, sem vazar o endereço", async () => {
    const result = await postAgentWebhook({
      url: "http://127.0.0.1:9/webhook/nexo",
      secret: SECRET,
      payload: noticePayload(notice),
    });
    expect(result).toEqual({ ok: false, error: "Não foi possível falar com o n8n." });
  });
});
