import { describe, expect, it } from "vitest";
import { createEvolutionClient, EvolutionError } from "./client.ts";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeFetch(response: unknown, status = 200) {
  const calls: Call[] = [];
  const fn = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return new Response(JSON.stringify(response), {
      status,
      headers: { "content-type": "application/json" },
    });
  };
  return { fn: fn as typeof fetch, calls };
}

const base = "https://evo.exemplo.com";

describe("cliente da Evolution", () => {
  it("getConnectionState", async () => {
    const f = fakeFetch({ instance: { instanceName: "nexo-dev", state: "open" } });
    const evo = createEvolutionClient({ baseUrl: `${base}/`, apiKey: "k", fetch: f.fn });
    expect(await evo.getConnectionState("nexo-dev")).toBe("open");
    expect(f.calls[0]).toMatchObject({
      url: `${base}/instance/connectionState/nexo-dev`,
      method: "GET",
      headers: { apikey: "k" },
    });
  });

  it("getQrCode", async () => {
    const f = fakeFetch({ base64: "data:image/png;base64,AAA", code: "x", count: 1 });
    const evo = createEvolutionClient({ baseUrl: base, apiKey: "k", fetch: f.fn });
    expect(await evo.getQrCode("nexo-dev")).toEqual({ base64: "data:image/png;base64,AAA" });
    expect(f.calls[0]?.url).toBe(`${base}/instance/connect/nexo-dev`);
  });

  it("createInstance devolve a apikey da instância (hash string ou objeto)", async () => {
    const f = fakeFetch({ instance: { instanceName: "nova" }, hash: "abc123" });
    const evo = createEvolutionClient({ baseUrl: base, apiKey: "k", fetch: f.fn });
    expect(await evo.createInstance("nova")).toEqual({ instance: "nova", apikey: "abc123" });
    expect(f.calls[0]).toMatchObject({
      url: `${base}/instance/create`,
      method: "POST",
      body: { instanceName: "nova", integration: "WHATSAPP-BAILEYS", qrcode: true },
    });
    const g = fakeFetch({ instance: { instanceName: "nova" }, hash: { apikey: "xyz" } });
    const evo2 = createEvolutionClient({ baseUrl: base, apiKey: "k", fetch: g.fn });
    expect((await evo2.createInstance("nova")).apikey).toBe("xyz");
  });

  it("sendText usa o número sem + e devolve o id da mensagem", async () => {
    const f = fakeFetch(
      { key: { id: "MSG1", fromMe: true, remoteJid: "5551@s.whatsapp.net" } },
      201,
    );
    const evo = createEvolutionClient({ baseUrl: base, apiKey: "k", fetch: f.fn });
    expect(await evo.sendText("nexo-dev", "+5551996233390", "Olá")).toEqual({
      waMessageId: "MSG1",
    });
    expect(f.calls[0]).toMatchObject({
      url: `${base}/message/sendText/nexo-dev`,
      method: "POST",
      body: { number: "5551996233390", text: "Olá" },
    });
  });

  it("sendText para contato @lid manda o JID inteiro", async () => {
    const f = fakeFetch({ key: { id: "MSG3" } }, 201);
    const evo = createEvolutionClient({ baseUrl: base, apiKey: "k", fetch: f.fn });
    await evo.sendText("nexo-dev", "112233445566778@lid", "Oi");
    expect(f.calls[0]?.body).toMatchObject({ number: "112233445566778@lid" });
  });

  it("sendText sem id na resposta lança", async () => {
    const f = fakeFetch({}, 201);
    const evo = createEvolutionClient({ baseUrl: base, apiKey: "k", fetch: f.fn });
    await expect(evo.sendText("nexo-dev", "+5551996233390", "Oi")).rejects.toThrow(/id/);
  });

  it("sendMedia", async () => {
    const f = fakeFetch({ key: { id: "MSG2" } }, 201);
    const evo = createEvolutionClient({ baseUrl: base, apiKey: "k", fetch: f.fn });
    const out = await evo.sendMedia("nexo-dev", "+5551996233390", {
      mediatype: "image",
      mimetype: "image/png",
      caption: "foto",
      fileName: "a.png",
      mediaBase64: "AAA",
    });
    expect(out).toEqual({ waMessageId: "MSG2" });
    expect(f.calls[0]).toMatchObject({
      url: `${base}/message/sendMedia/nexo-dev`,
      body: {
        number: "5551996233390",
        mediatype: "image",
        mimetype: "image/png",
        caption: "foto",
        fileName: "a.png",
        media: "AAA",
      },
    });
  });

  it("getBase64FromMediaMessage", async () => {
    const f = fakeFetch({ base64: "QUJD", mimetype: "audio/ogg", mediaType: "audioMessage" });
    const evo = createEvolutionClient({ baseUrl: base, apiKey: "k", fetch: f.fn });
    expect(await evo.getBase64FromMediaMessage("nexo-dev", { key: { id: "M" } })).toEqual({
      base64: "QUJD",
      mimetype: "audio/ogg",
    });
    expect(f.calls[0]).toMatchObject({
      url: `${base}/chat/getBase64FromMediaMessage/nexo-dev`,
      body: { message: { key: { id: "M" } }, convertToMp4: false },
    });
  });

  it("setInstanceWebhook", async () => {
    const f = fakeFetch({ webhook: {} }, 201);
    const evo = createEvolutionClient({ baseUrl: base, apiKey: "k", fetch: f.fn });
    await evo.setInstanceWebhook("nexo-dev", {
      url: "https://t/webhooks/evolution/s",
      events: ["MESSAGES_UPSERT"],
    });
    expect(f.calls[0]).toMatchObject({
      url: `${base}/webhook/set/nexo-dev`,
      body: {
        webhook: {
          enabled: true,
          url: "https://t/webhooks/evolution/s",
          byEvents: false,
          base64: false,
          events: ["MESSAGES_UPSERT"],
        },
      },
    });
  });

  it("401 vira EvolutionError com status e corpo", async () => {
    const f = fakeFetch({ status: 401, error: "Unauthorized" }, 401);
    const evo = createEvolutionClient({ baseUrl: base, apiKey: "errada", fetch: f.fn });
    const err = await evo.getConnectionState("x").catch((e) => e);
    expect(err).toBeInstanceOf(EvolutionError);
    expect(err).toMatchObject({ status: 401, body: { error: "Unauthorized" } });
  });
});
