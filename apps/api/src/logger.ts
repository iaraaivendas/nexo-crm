import type { IncomingHttpHeaders } from "node:http";

/**
 * Segmentos de caminho que são segredo ou token: o valor vira `***` no log. No webhook da Uazapi
 * o segredo é o segundo segmento (`/webhooks/uazapi/<conexão>/<segredo>`); o id da conexão fica.
 */
const SECRET_SEGMENTS =
  /^(\/webhooks\/evolution\/|\/webhooks\/uazapi\/[^/?#]+\/|\/api\/auth\/reset-password\/|\/api\/invitations\/)[^/?#]+/;

/**
 * URL como vai para o log: segredo do webhook, token de redefinição de senha e id de convite
 * viram `***`, e a query string inteira vira `?***` (traz token, código do Google e busca por
 * nome de paciente).
 */
export function redactUrl(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  const q = url.indexOf("?");
  const path = q < 0 ? url : url.slice(0, q);
  return path.replace(SECRET_SEGMENTS, "$1***") + (q < 0 ? "" : "?***");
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
 * só que com o segredo dos webhooks (Evolution e Uazapi) apagado da URL.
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
