import { describe, expect, it } from "vitest";
import { normalizeMessage } from "../src/evolution/normalize-message.ts";
import { fixture } from "./helpers.ts";

const withMessage = (message: Record<string, unknown>, key: Record<string, unknown> = {}) => {
  const base = fixture("messages.upsert.text");
  const data = base.data as Record<string, unknown>;
  return {
    ...base,
    data: { ...data, key: { ...(data.key as object), ...key }, message },
  };
};

describe("normalizeMessage", () => {
  it("texto recebido vira mensagem com telefone E.164", () => {
    const m = normalizeMessage(fixture("messages.upsert.text"));
    expect(m).toMatchObject({
      waMessageId: "3EB0TEXTO0001",
      remoteJid: "5551900000001@s.whatsapp.net",
      phone: "+5551900000001",
      fromMe: false,
      pushName: "Paciente Teste",
      type: "text",
      text: "Oi, quero saber do procedimento",
      source: "unknown",
    });
    expect(m?.sentAt.toISOString()).toBe(new Date(1796656800 * 1000).toISOString());
    expect(m?.media).toBeUndefined();
  });

  it("grupo, status e newsletter são ignorados", () => {
    expect(normalizeMessage(fixture("messages.upsert.group"))).toBeNull();
    expect(normalizeMessage(fixture("messages.upsert.status"))).toBeNull();
    expect(normalizeMessage(fixture("messages.upsert.newsletter"))).toBeNull();
  });

  it("imagem marca mídia para baixar e usa a legenda como texto", () => {
    const m = normalizeMessage(fixture("messages.upsert.image"));
    expect(m).toMatchObject({
      type: "image",
      text: "Foto do antes",
      media: { mimetype: "image/jpeg", needsDownload: true },
    });
  });

  it("enviada pelo celular da empresa: fromMe e origem phone", () => {
    const m = normalizeMessage(fixture("messages.upsert.fromme"));
    expect(m).toMatchObject({ fromMe: true, source: "phone", text: "Olá! Temos horário amanhã." });
  });

  it("SEND_MESSAGE é envio pela API", () => {
    const p = fixture("messages.upsert.fromme");
    expect(normalizeMessage({ ...p, event: "send.message" })?.source).toBe("api");
    expect(normalizeMessage({ ...p, event: "SEND_MESSAGE" })?.source).toBe("api");
  });

  it("@lid usa o número alternativo quando vem", () => {
    const m = normalizeMessage(fixture("messages.upsert.lid"));
    expect(m).toMatchObject({ remoteJid: "112233445566778@lid", phone: "+5551900000002" });
  });

  it("@lid sem número alternativo fica sem telefone", () => {
    const m = normalizeMessage(withMessage({ conversation: "Oi" }, { remoteJid: "998877@lid" }));
    expect(m).toMatchObject({ remoteJid: "998877@lid", phone: null });
  });

  it("número estrangeiro do JID vira E.164", () => {
    const m = normalizeMessage(
      withMessage({ conversation: "Hi" }, { remoteJid: "14155550123@s.whatsapp.net" }),
    );
    expect(m?.phone).toBe("+14155550123");
  });

  it("documento dentro de documentWithCaptionMessage", () => {
    const m = normalizeMessage(
      withMessage({
        documentWithCaptionMessage: {
          message: {
            documentMessage: {
              mimetype: "application/pdf",
              fileName: "exame.pdf",
              caption: "Segue o exame",
            },
          },
        },
      }),
    );
    expect(m).toMatchObject({
      type: "document",
      text: "Segue o exame",
      media: { mimetype: "application/pdf", fileName: "exame.pdf", needsDownload: true },
    });
  });

  it("áudio, vídeo e figurinha têm mídia", () => {
    const audio = normalizeMessage(
      withMessage({ audioMessage: { mimetype: "audio/ogg; codecs=opus", ptt: true, seconds: 7 } }),
    );
    expect(audio).toMatchObject({
      type: "audio",
      text: null,
      media: { mimetype: "audio/ogg; codecs=opus" },
      meta: { durationSec: 7 },
    });
    const video = normalizeMessage(withMessage({ videoMessage: { mimetype: "video/mp4" } }));
    expect(video?.type).toBe("video");
    const sticker = normalizeMessage(withMessage({ stickerMessage: { mimetype: "image/webp" } }));
    expect(sticker).toMatchObject({ type: "sticker", media: { mimetype: "image/webp" } });
  });

  it("mensagem temporária (ephemeral) é desembrulhada", () => {
    const m = normalizeMessage(
      withMessage({ ephemeralMessage: { message: { extendedTextMessage: { text: "some" } } } }),
    );
    expect(m).toMatchObject({ type: "text", text: "some" });
  });

  it("localização vira texto e guarda coordenadas", () => {
    const m = normalizeMessage(
      withMessage({
        locationMessage: {
          degreesLatitude: -30.03,
          degreesLongitude: -51.23,
          name: "Clínica",
          address: "Moinhos de Vento",
        },
      }),
    );
    expect(m).toMatchObject({
      type: "location",
      text: "Clínica — Moinhos de Vento",
      meta: { latitude: -30.03, longitude: -51.23 },
    });
  });

  it("contato compartilhado vira texto com o número do vCard", () => {
    const m = normalizeMessage(
      withMessage({
        contactMessage: {
          displayName: "Dra. Alessandra",
          vcard:
            "BEGIN:VCARD\nVERSION:3.0\nFN:Dra. Alessandra\nTEL;type=CELL;waid=5551999990000:+55 51 99999-0000\nEND:VCARD",
        },
      }),
    );
    expect(m).toMatchObject({ type: "contact", text: "Contato: Dra. Alessandra (+5551999990000)" });
  });

  it("reação, protocolo e chave de grupo não são mensagens", () => {
    expect(normalizeMessage(withMessage({ reactionMessage: { text: "👍" } }))).toBeNull();
    expect(normalizeMessage(withMessage({ protocolMessage: { type: 0 } }))).toBeNull();
    expect(
      normalizeMessage(withMessage({ senderKeyDistributionMessage: { groupId: "x" } })),
    ).toBeNull();
  });

  it("tipo desconhecido vira other", () => {
    const m = normalizeMessage(withMessage({ pollCreationMessageV3: { name: "Enquete" } }));
    expect(m).toMatchObject({ type: "other", text: null });
  });

  it("sem key.id ou sem data devolve null", () => {
    expect(normalizeMessage({ event: "messages.upsert", instance: "x", data: {} })).toBeNull();
    expect(normalizeMessage({ event: "messages.upsert", instance: "x", data: null })).toBeNull();
  });
});
