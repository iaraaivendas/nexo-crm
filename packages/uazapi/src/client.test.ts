import { describe, expect, it } from "vitest";
import { createUazapiClient, stripTokens, UazapiError } from "./client.ts";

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

const base = "https://srv.uazapi.com";

function connectedStatus() {
  const f = fakeFetch({
    instance: { status: "connected", profileName: "Matheus", qrcode: "", paircode: "" },
    status: {
      connected: true,
      loggedIn: true,
      jid: { user: "5511999990000", agent: 0, device: 0, server: "s.whatsapp.net" },
    },
  });
  return createUazapiClient({ baseUrl: base, fetch: f.fn }).getStatus("T1");
}

describe("cliente da Uazapi", () => {
  it("createInstance usa admintoken e devolve o token", async () => {
    const f = fakeFetch({ token: "T1", instance: { id: "r1", name: "nexo-teste" } });
    const uaz = createUazapiClient({ baseUrl: `${base}/`, adminToken: "AT", fetch: f.fn });
    expect(await uaz.createInstance("nexo-teste")).toEqual({ token: "T1" });
    expect(f.calls[0]).toMatchObject({
      url: `${base}/instance/create`,
      method: "POST",
      headers: { admintoken: "AT", "content-type": "application/json" },
      body: { name: "nexo-teste", systemName: "Nexo" },
    });
  });

  it("sendText usa o token da instância e devolve o messageid", async () => {
    const f = fakeFetch({ id: "5511999990000:3EB0", messageid: "3EB0" });
    const uaz = createUazapiClient({ baseUrl: base, fetch: f.fn });
    expect(await uaz.sendText("T1", "5511999990000", "oi")).toEqual({ waMessageId: "3EB0" });
    expect(f.calls[0]).toMatchObject({
      url: `${base}/send/text`,
      method: "POST",
      headers: { token: "T1" },
      body: { number: "5511999990000", text: "oi" },
    });
  });

  it("sendMedia de documento manda docName e legenda", async () => {
    const f = fakeFetch({ messageid: "3EB1" });
    const uaz = createUazapiClient({ baseUrl: base, fetch: f.fn });
    const r = await uaz.sendMedia("T1", "5511999990000", {
      type: "document",
      base64: "QUJD",
      mimetype: "application/pdf",
      fileName: "proposta.pdf",
      caption: "Segue",
    });
    expect(r).toEqual({ waMessageId: "3EB1" });
    expect(f.calls[0]).toMatchObject({
      url: `${base}/send/media`,
      headers: { token: "T1" },
      body: {
        number: "5511999990000",
        type: "document",
        file: "QUJD",
        mimetype: "application/pdf",
        text: "Segue",
        docName: "proposta.pdf",
      },
    });
  });

  it("sendMedia de imagem não manda docName", async () => {
    const f = fakeFetch({ messageid: "3EB2" });
    const uaz = createUazapiClient({ baseUrl: base, fetch: f.fn });
    await uaz.sendMedia("T1", "5511999990000", {
      type: "image",
      base64: "QUJD",
      mimetype: "image/png",
      fileName: "foto.png",
    });
    const body = f.calls[0]?.body as Record<string, unknown>;
    expect(body).toEqual({
      number: "5511999990000",
      type: "image",
      file: "QUJD",
      mimetype: "image/png",
    });
    expect("docName" in body).toBe(false);
    expect("text" in body).toBe(false);
  });

  it("getStatus mapeia estado, número e QR", async () => {
    await expect(connectedStatus()).resolves.toEqual({
      state: "connected",
      connected: true,
      phone: "5511999990000",
      profileName: "Matheus",
      qrcode: null,
      paircode: null,
    });

    const f = fakeFetch({
      instance: {
        id: "r1",
        token: "T1",
        status: "connecting",
        paircode: "",
        qrcode: "data:image/png;base64,iVBOR",
        name: "nexo-teste",
        profileName: "",
        lastDisconnectReason: "",
      },
      status: { connected: false, loggedIn: false, jid: null },
    });
    const uaz = createUazapiClient({ baseUrl: base, fetch: f.fn });
    const s = await uaz.getStatus("T1");
    expect(s.state).toBe("connecting");
    expect(s.connected).toBe(false);
    expect(s.phone).toBeNull();
    expect(s.profileName).toBeNull();
    expect(s.paircode).toBeNull();
    expect(s.qrcode?.startsWith("data:image/png;base64,")).toBe(true);
    expect(f.calls[0]).toMatchObject({
      url: `${base}/instance/status`,
      method: "GET",
      headers: { token: "T1" },
    });
  });

  it("connect com 409 devolve o status", async () => {
    const calls: string[] = [];
    const fn = async (url: string | URL | Request, init?: RequestInit) => {
      calls.push(`${init?.method} ${String(url)}`);
      if (init?.method === "POST") {
        return new Response(JSON.stringify({ error: "already connecting" }), { status: 409 });
      }
      return new Response(
        JSON.stringify({
          instance: { status: "connecting", qrcode: "data:image/png;base64,AAA" },
          status: { connected: false, jid: null },
        }),
        { status: 200 },
      );
    };
    const uaz = createUazapiClient({ baseUrl: base, fetch: fn as typeof fetch });
    const s = await uaz.connect("T1");
    expect(s.state).toBe("connecting");
    expect(s.qrcode).toBe("data:image/png;base64,AAA");
    expect(calls).toEqual([`POST ${base}/instance/connect`, `GET ${base}/instance/status`]);
  });

  it("setWebhook assina messages, messages_update e connection", async () => {
    const f = fakeFetch({});
    const uaz = createUazapiClient({ baseUrl: base, fetch: f.fn });
    await uaz.setWebhook("T1", "https://nexo.exemplo.com/webhooks/uazapi/seg");
    expect(f.calls[0]).toMatchObject({
      url: `${base}/webhook`,
      method: "POST",
      headers: { token: "T1" },
      body: {
        enabled: true,
        url: "https://nexo.exemplo.com/webhooks/uazapi/seg",
        events: ["messages", "messages_update", "connection"],
        excludeMessages: [],
        addUrlEvents: false,
        addUrlTypesMessages: false,
      },
    });
  });

  it("downloadMedia pede o arquivo em link e o áudio em mp3", async () => {
    const f = fakeFetch({ fileURL: "https://srv.uazapi.com/files/a.mp3", mimetype: "audio/mpeg" });
    const uaz = createUazapiClient({ baseUrl: base, fetch: f.fn });
    expect(await uaz.downloadMedia("T1", "3EB0")).toEqual({
      fileURL: "https://srv.uazapi.com/files/a.mp3",
      mimetype: "audio/mpeg",
    });
    expect(f.calls[0]).toMatchObject({
      url: `${base}/message/download`,
      method: "POST",
      body: { id: "3EB0", return_base64: false, generate_mp3: true },
    });
  });

  it("erro 500 traz o error_key e não expõe o token", async () => {
    const f = fakeFetch(
      {
        error: "reachout timelock",
        error_key: "WHATSAPP_REACHOUT_TIMELOCK",
        provider_code: 463,
        token: "T1",
      },
      500,
    );
    const uaz = createUazapiClient({ baseUrl: base, fetch: f.fn });
    const error = await uaz.sendText("T1", "5511999990000", "oi").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UazapiError);
    const e = error as UazapiError;
    expect(e.status).toBe(500);
    expect(e.code).toBe("WHATSAPP_REACHOUT_TIMELOCK");
    expect(e.message).toBe("Uazapi respondeu 500");
    expect(JSON.stringify(e.body)).not.toContain("T1");
    expect(JSON.stringify(e.body)).toContain("WHATSAPP_REACHOUT_TIMELOCK");
    expect(e.message).not.toContain("T1");
    expect(String(e)).not.toContain("T1");
  });

  it("createInstance sem adminToken lança", async () => {
    const f = fakeFetch({});
    const uaz = createUazapiClient({ baseUrl: base, fetch: f.fn });
    const error = await uaz.createInstance("x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UazapiError);
    expect((error as UazapiError).status).toBe(0);
    expect((error as UazapiError).message).toBe("Uazapi sem token de administrador");
    expect(f.calls).toHaveLength(0);
  });
});

describe("stripTokens", () => {
  it("tira o token em qualquer nível, inclusive dentro de listas, e não muda o original", () => {
    const original = {
      token: "T1",
      chat: { token: "T1", id: "r1" },
      itens: [{ token: "T1", ok: 1 }],
    };
    const clean = stripTokens(original);
    expect(clean).toEqual({ chat: { id: "r1" }, itens: [{ ok: 1 }] });
    expect(original.chat.token).toBe("T1");
    expect(original.itens[0]?.token).toBe("T1");
    expect(clean).not.toBe(original);
  });
});
