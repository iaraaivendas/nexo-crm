import type { ConnectionState, MediaToSend } from "./types.ts";

export class EvolutionError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`Evolution API respondeu ${status}`);
  }
}

export interface EvolutionClientOptions {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const digits = (phone: string) => phone.replace(/\D/g, "");
/** Telefone vira só dígitos; JID (ex.: @lid) vai inteiro. */
const recipient = (to: string) => (to.includes("@") ? to : digits(to));
const requireId = (id: string | undefined) => {
  if (!id) throw new Error("A Evolution não devolveu o id da mensagem enviada");
  return id;
};

export function createEvolutionClient(opts: EvolutionClientOptions) {
  const base = opts.baseUrl.replace(/\/+$/, "");
  const doFetch = opts.fetch ?? fetch;

  async function call<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    apiKey?: string,
  ): Promise<T> {
    const res = await doFetch(`${base}${path}`, {
      method,
      headers: { apikey: apiKey ?? opts.apiKey, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      // corpo não-JSON: devolve o texto como veio
    }
    if (!res.ok) throw new EvolutionError(res.status, parsed);
    return parsed as T;
  }

  const enc = encodeURIComponent;

  return {
    async getConnectionState(instance: string): Promise<ConnectionState> {
      const r = await call<{ instance?: { state?: string }; state?: string }>(
        "GET",
        `/instance/connectionState/${enc(instance)}`,
      );
      const state = r.instance?.state ?? r.state;
      return state === "open" || state === "connecting" ? state : "close";
    },

    /** Dados de uma instância existente: apikey (token), número e nome do perfil. */
    async fetchInstance(
      name: string,
    ): Promise<{ apikey: string | null; phone: string | null; profileName: string | null }> {
      const r = await call<
        Array<{
          name?: string;
          token?: string;
          ownerJid?: string;
          profileName?: string;
          instance?: { instanceName?: string; owner?: string; profileName?: string };
        }>
      >("GET", `/instance/fetchInstances?instanceName=${enc(name)}`);
      const item = Array.isArray(r) ? r[0] : undefined;
      if (!item) throw new EvolutionError(404, { error: "instance_not_found" });
      const jid = item.ownerJid ?? item.instance?.owner ?? null;
      return {
        apikey: item.token ?? null,
        phone: jid ? `+${jid.split("@")[0]}` : null,
        profileName: item.profileName ?? item.instance?.profileName ?? null,
      };
    },

    async getQrCode(instance: string): Promise<{ base64: string }> {
      const r = await call<{ base64?: string; qrcode?: { base64?: string } }>(
        "GET",
        `/instance/connect/${enc(instance)}`,
      );
      return { base64: r.base64 ?? r.qrcode?.base64 ?? "" };
    },

    async createInstance(name: string): Promise<{ instance: string; apikey: string }> {
      const r = await call<{
        instance?: { instanceName?: string };
        hash?: string | { apikey?: string };
      }>("POST", "/instance/create", {
        instanceName: name,
        integration: "WHATSAPP-BAILEYS",
        qrcode: true,
      });
      const apikey = typeof r.hash === "string" ? r.hash : (r.hash?.apikey ?? "");
      return { instance: r.instance?.instanceName ?? name, apikey };
    },

    async sendText(instance: string, to: string, text: string): Promise<{ waMessageId: string }> {
      const r = await call<{ key?: { id?: string } }>(
        "POST",
        `/message/sendText/${enc(instance)}`,
        {
          number: recipient(to),
          text,
        },
      );
      return { waMessageId: requireId(r.key?.id) };
    },

    async sendMedia(
      instance: string,
      to: string,
      media: MediaToSend,
    ): Promise<{ waMessageId: string }> {
      const r = await call<{ key?: { id?: string } }>(
        "POST",
        `/message/sendMedia/${enc(instance)}`,
        {
          number: recipient(to),
          mediatype: media.mediatype,
          mimetype: media.mimetype,
          caption: media.caption ?? "",
          fileName: media.fileName ?? "",
          media: media.mediaBase64,
        },
      );
      return { waMessageId: requireId(r.key?.id) };
    },

    async getBase64FromMediaMessage(
      instance: string,
      message: { key: { id: string } },
    ): Promise<{ base64: string; mimetype: string }> {
      const r = await call<{ base64: string; mimetype: string }>(
        "POST",
        `/chat/getBase64FromMediaMessage/${enc(instance)}`,
        { message, convertToMp4: false },
      );
      return { base64: r.base64, mimetype: r.mimetype };
    },

    async setInstanceWebhook(
      instance: string,
      webhook: { url: string; events: string[] },
    ): Promise<void> {
      await call("POST", `/webhook/set/${enc(instance)}`, {
        webhook: {
          enabled: true,
          url: webhook.url,
          byEvents: false,
          base64: false,
          events: webhook.events,
        },
      });
    },
  };
}

export type EvolutionClient = ReturnType<typeof createEvolutionClient>;
