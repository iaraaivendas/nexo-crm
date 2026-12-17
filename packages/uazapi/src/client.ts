export interface UazapiClientOptions {
  baseUrl: string;
  adminToken?: string | null;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export type UazapiState = "disconnected" | "connecting" | "connected" | "hibernated";

export interface UazapiStatus {
  state: UazapiState;
  connected: boolean;
  phone: string | null;
  profileName: string | null;
  qrcode: string | null;
  paircode: string | null;
}

export type UazapiMediaType = "image" | "video" | "document" | "audio" | "ptt";

export interface UazapiMedia {
  type: UazapiMediaType;
  base64: string;
  mimetype: string;
  fileName?: string;
  caption?: string;
}

export class UazapiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    readonly body: unknown,
    message?: string,
  ) {
    super(message ?? `Uazapi respondeu ${status}`);
    this.name = "UazapiError";
  }
}

/**
 * Copia o corpo sem nenhum campo `token`, em qualquer nível, para ele nunca ir parar num erro,
 * log ou banco. O original não é alterado.
 */
export function stripTokens(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripTokens);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key.toLowerCase() !== "token")
        .map(([key, v]) => [key, stripTokens(v)]),
    );
  }
  return value;
}

const STATES: readonly string[] = ["disconnected", "connecting", "connected", "hibernated"];

const asString = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

interface StatusResponse {
  instance?: {
    status?: string;
    profileName?: string;
    qrcode?: string;
    paircode?: string;
  } | null;
  status?: { connected?: boolean; jid?: { user?: string } | null } | null;
}

function toStatus(r: StatusResponse | null, fallback: UazapiState): UazapiStatus {
  const state = r?.instance?.status;
  return {
    state: state && STATES.includes(state) ? (state as UazapiState) : fallback,
    connected: r?.status?.connected === true,
    phone: asString(r?.status?.jid?.user),
    profileName: asString(r?.instance?.profileName),
    qrcode: asString(r?.instance?.qrcode),
    paircode: asString(r?.instance?.paircode),
  };
}

const requireMessageId = (r: { messageid?: string } | null) => {
  if (!r?.messageid) throw new UazapiError(200, null, null, "Uazapi não devolveu o id da mensagem");
  return { waMessageId: r.messageid };
};

export interface UazapiClient {
  createInstance(name: string): Promise<{ token: string }>;
  getStatus(token: string): Promise<UazapiStatus>;
  connect(token: string): Promise<UazapiStatus>;
  deleteInstance(token: string): Promise<void>;
  setWebhook(token: string, url: string): Promise<void>;
  getWebhook(token: string): Promise<{ enabled: boolean; url: string | null }>;
  sendText(token: string, number: string, text: string): Promise<{ waMessageId: string }>;
  sendMedia(token: string, number: string, media: UazapiMedia): Promise<{ waMessageId: string }>;
  downloadMedia(
    token: string,
    messageId: string,
  ): Promise<{ fileURL: string; mimetype: string | null }>;
}

export function createUazapiClient(opts: UazapiClientOptions): UazapiClient {
  const base = opts.baseUrl.replace(/\/+$/, "");
  const doFetch = opts.fetch ?? fetch;

  async function call<T>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    req: { token?: string; admin?: boolean; body?: unknown } = {},
  ): Promise<T> {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (req.token) headers.token = req.token;
    if (req.admin) {
      if (!opts.adminToken)
        throw new UazapiError(0, null, null, "Uazapi sem token de administrador");
      headers.admintoken = opts.adminToken;
    }
    let res: Response;
    let text: string;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers,
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
      });
      text = await res.text();
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError")
      ) {
        throw new UazapiError(0, null, null, "Uazapi não respondeu a tempo");
      }
      throw error;
    }
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      // corpo não-JSON: devolve o texto como veio
    }
    if (!res.ok) {
      const body = typeof parsed === "string" ? null : stripTokens(parsed);
      const code = (body as { error_key?: unknown } | null)?.error_key;
      throw new UazapiError(res.status, typeof code === "string" ? code : null, body);
    }
    return parsed as T;
  }

  async function getStatus(token: string): Promise<UazapiStatus> {
    const r = await call<StatusResponse | null>("GET", "/instance/status", { token });
    return toStatus(r, "disconnected");
  }

  return {
    async createInstance(name) {
      const r = await call<{ token?: string } | null>("POST", "/instance/create", {
        admin: true,
        body: { name, systemName: "Nexo" },
      });
      if (!r?.token)
        throw new UazapiError(200, null, null, "Uazapi não devolveu o token da instância");
      return { token: r.token };
    },

    getStatus,

    async connect(token) {
      try {
        const r = await call<StatusResponse | null>("POST", "/instance/connect", {
          token,
          body: {},
        });
        return toStatus(r, "connecting");
      } catch (error) {
        if (error instanceof UazapiError && error.status === 409) return getStatus(token);
        throw error;
      }
    },

    async deleteInstance(token) {
      await call("DELETE", "/instance", { token });
    },

    async setWebhook(token, url) {
      await call("POST", "/webhook", {
        token,
        body: {
          enabled: true,
          url,
          events: ["messages", "messages_update", "connection"],
          excludeMessages: [],
          addUrlEvents: false,
          addUrlTypesMessages: false,
        },
      });
    },

    async getWebhook(token) {
      const r = await call<
        { enabled?: boolean; url?: string } | Array<{ enabled?: boolean; url?: string }> | null
      >("GET", "/webhook", { token });
      const item = Array.isArray(r) ? r[0] : r;
      return { enabled: item?.enabled === true, url: asString(item?.url) };
    },

    async sendText(token, number, text) {
      const r = await call<{ messageid?: string } | null>("POST", "/send/text", {
        token,
        body: { number, text },
      });
      return requireMessageId(r);
    },

    async sendMedia(token, number, media) {
      const r = await call<{ messageid?: string } | null>("POST", "/send/media", {
        token,
        body: {
          number,
          type: media.type,
          file: media.base64,
          mimetype: media.mimetype,
          ...(media.caption ? { text: media.caption } : {}),
          ...(media.type === "document" && media.fileName ? { docName: media.fileName } : {}),
        },
      });
      return requireMessageId(r);
    },

    async downloadMedia(token, messageId) {
      const r = await call<{ fileURL?: string; mimetype?: string } | null>(
        "POST",
        "/message/download",
        { token, body: { id: messageId, return_base64: false, generate_mp3: true } },
      );
      if (!r?.fileURL)
        throw new UazapiError(200, null, null, "Uazapi não devolveu o link do arquivo");
      return { fileURL: r.fileURL, mimetype: asString(r.mimetype) };
    },
  };
}
