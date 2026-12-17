import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  normalizeUazapiMessage,
  stripInstanceToken,
  type UazapiPayload,
} from "../src/uazapi/normalize.ts";

const fixture = (name: string): UazapiPayload =>
  JSON.parse(readFileSync(new URL(`./fixtures/uazapi/${name}.json`, import.meta.url), "utf8"));

/** Troca campos de `message` numa cópia da fixture. */
const withMessage = (name: string, over: Record<string, unknown>): UazapiPayload => {
  const p = fixture(name);
  return { ...p, message: { ...(p.message as object), ...over } };
};

describe("normalizeUazapiMessage", () => {
  it("texto recebido vira mensagem do contato", () => {
    const m = normalizeUazapiMessage(fixture("texto"));
    expect(m).toMatchObject({
      waMessageId: "3EB0TEXTO0001",
      remoteJid: "5511888888888@s.whatsapp.net",
      phone: "+5511888888888",
      fromMe: false,
      pushName: "Cliente Teste",
      type: "text",
      text: "oi",
      source: "unknown",
    });
    expect(m?.sentAt.toISOString()).toBe(new Date(1765800000000).toISOString());
    expect(m?.media).toBeUndefined();
  });

  it("enviada pela API é source api", () => {
    const m = normalizeUazapiMessage(fixture("enviada-pela-api"));
    expect(m).toMatchObject({ fromMe: true, source: "api", pushName: null, type: "text" });
  });

  it("enviada pelo celular é source phone", () => {
    const m = normalizeUazapiMessage(fixture("enviada-pelo-celular"));
    expect(m).toMatchObject({ fromMe: true, source: "phone", pushName: null });
  });

  it("imagem pede download e traz a legenda", () => {
    const m = normalizeUazapiMessage(fixture("imagem"));
    expect(m).toMatchObject({
      type: "image",
      text: "Foto do antes",
      media: { mimetype: "image/jpeg", needsDownload: true },
    });
  });

  it("áudio e vídeo pedem download; o mimetype do aviso vence o padrão", () => {
    expect(normalizeUazapiMessage(fixture("audio"))).toMatchObject({
      type: "audio",
      text: null,
      media: { mimetype: "audio/ogg; codecs=opus", needsDownload: true },
      meta: { durationSec: 7 },
    });
    expect(normalizeUazapiMessage(fixture("video"))).toMatchObject({
      type: "video",
      text: "Veja o vídeo",
      media: { mimetype: "video/mp4", needsDownload: true },
    });
  });

  it("sem mimetype no aviso, vale o padrão da tabela", () => {
    const m = normalizeUazapiMessage(withMessage("audio", { content: { seconds: 3 } }));
    expect(m?.media).toEqual({ mimetype: "audio/mpeg", needsDownload: true });
  });

  it("documento traz o nome do arquivo", () => {
    const m = normalizeUazapiMessage(fixture("documento"));
    expect(m).toMatchObject({
      type: "document",
      text: "Segue o orçamento",
      media: { mimetype: "application/pdf", fileName: "orcamento.pdf", needsDownload: true },
    });
  });

  it("documento sem fileName usa o título", () => {
    const m = normalizeUazapiMessage(
      withMessage("documento", { content: { title: "Orçamento", mimetype: "application/pdf" } }),
    );
    expect(m?.media?.fileName).toBe("Orçamento");
  });

  it("figurinha, localização e contato seguem a tabela de tipos", () => {
    expect(
      normalizeUazapiMessage(
        withMessage("texto", { messageType: "StickerMessage", text: "", content: {} }),
      ),
    ).toMatchObject({
      type: "sticker",
      text: null,
      media: { mimetype: "image/webp", needsDownload: true },
    });
    const location = { degreesLatitude: -23.5, degreesLongitude: -46.6, name: "Clínica" };
    const loc = normalizeUazapiMessage(
      withMessage("texto", { messageType: "LocationMessage", text: "", content: location }),
    );
    expect(loc).toMatchObject({ type: "location", text: null, meta: { content: location } });
    expect(loc?.media).toBeUndefined();
    const card = { displayName: "Maria", vcard: "BEGIN:VCARD\nEND:VCARD" };
    expect(
      normalizeUazapiMessage(
        withMessage("texto", { messageType: "ContactMessage", text: "", content: card }),
      ),
    ).toMatchObject({ type: "contact", text: null, meta: { content: card } });
  });

  it("tipo desconhecido vira other, com texto se houver", () => {
    expect(
      normalizeUazapiMessage(
        withMessage("texto", { messageType: "PollCreationMessage", text: "Enquete?" }),
      ),
    ).toMatchObject({ type: "other", text: "Enquete?" });
    expect(
      normalizeUazapiMessage(
        withMessage("texto", { messageType: "BotInvokeMessage", text: "", content: {} }),
      ),
    ).toMatchObject({ type: "other", text: null });
  });

  it("contato só com @lid fica sem telefone", () => {
    const m = normalizeUazapiMessage(fixture("lid"));
    expect(m).toMatchObject({ remoteJid: "112233445566778@lid", phone: null, type: "text" });
  });

  it("grupo, canal e reação são descartados na Parte A", () => {
    expect(normalizeUazapiMessage(fixture("grupo"))).toBeNull();
    expect(normalizeUazapiMessage(fixture("canal"))).toBeNull();
    expect(normalizeUazapiMessage(fixture("reacao"))).toBeNull();
  });

  it("lista de transmissão, fixação, voto de enquete e edição também são descartados", () => {
    expect(normalizeUazapiMessage(withMessage("texto", { chatid: "status@broadcast" }))).toBeNull();
    expect(
      normalizeUazapiMessage(withMessage("texto", { messageType: "PinInChatMessage" })),
    ).toBeNull();
    expect(
      normalizeUazapiMessage(withMessage("texto", { messageType: "PollUpdateMessage" })),
    ).toBeNull();
    expect(normalizeUazapiMessage(withMessage("texto", { edited: "3EB0TEXTO0000" }))).toBeNull();
  });

  it.each([
    "ProtocolMessage",
    "EncReactionMessage",
    "KeepInChatMessage",
    "EditedMessage",
    "SenderKeyDistributionMessage",
    "MessageContextInfo",
  ])("%s não é mensagem para a caixa", (messageType) => {
    expect(normalizeUazapiMessage(withMessage("texto", { messageType }))).toBeNull();
  });

  it("timestamp em segundos vale o mesmo que em milissegundos", () => {
    const emMs = normalizeUazapiMessage(withMessage("texto", { messageTimestamp: 1765800000000 }));
    const emSegundos = normalizeUazapiMessage(
      withMessage("texto", { messageTimestamp: 1765800000 }),
    );
    const emSegundosTexto = normalizeUazapiMessage(
      withMessage("texto", { messageTimestamp: "1765800000" }),
    );
    expect(emSegundos?.sentAt.toISOString()).toBe(emMs?.sentAt.toISOString());
    expect(emSegundosTexto?.sentAt.toISOString()).toBe(emMs?.sentAt.toISOString());
  });

  it("sem messageid ou chatid devolve null", () => {
    expect(normalizeUazapiMessage(withMessage("texto", { messageid: "" }))).toBeNull();
    expect(normalizeUazapiMessage(withMessage("texto", { chatid: undefined }))).toBeNull();
    expect(normalizeUazapiMessage({ EventType: "messages" })).toBeNull();
  });

  it("aviso que não é de mensagem devolve null", () => {
    expect(normalizeUazapiMessage(fixture("lida"))).toBeNull();
    expect(normalizeUazapiMessage(fixture("conexao-desligada"))).toBeNull();
  });
});

describe("stripInstanceToken", () => {
  it("tira o token e não muda o original", () => {
    const original = fixture("texto");
    expect(original.token).toBe("T1");
    const clean = stripInstanceToken(original);
    expect("token" in clean).toBe(false);
    expect(clean).toMatchObject({ EventType: "messages", owner: "5511999990000" });
    expect(original.token).toBe("T1");
    expect(clean).not.toBe(original);
  });

  it("devolve a cópia sem token mesmo quando o aviso não tinha token", () => {
    expect(stripInstanceToken({ EventType: "connection" })).toEqual({ EventType: "connection" });
  });
});
