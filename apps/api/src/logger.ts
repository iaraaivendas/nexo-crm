import type { IncomingHttpHeaders } from "node:http";

/** `/webhooks/evolution/<segredo>` → `/webhooks/evolution/***`: o segredo não vai para o log. */
export function redactUrl(url: string | undefined): string | undefined {
  return url?.replace(/^(\/webhooks\/evolution\/)[^/?#]+/, "$1***");
}

interface LoggedRequest {
  method?: string;
  url?: string;
  headers?: IncomingHttpHeaders;
  host?: string;
  ip?: string;
  socket?: { remotePort?: number };
}

/**
 * Opções do logger da API: o mesmo `req` do logger padrão do Fastify (lib/logger-pino.js),
 * só que com o segredo do webhook da Evolution apagado da URL.
 */
export const loggerOptions = {
  serializers: {
    req: (req: LoggedRequest) => ({
      method: req.method,
      url: redactUrl(req.url),
      version: req.headers?.["accept-version"] as string | undefined,
      host: req.host,
      remoteAddress: req.ip,
      remotePort: req.socket ? req.socket.remotePort : undefined,
    }),
  },
};
