/**
 * URL que a Uazapi chama para uma conexão: `<base pública>/webhooks/uazapi/<conexão>/<segredo>`.
 * A API monta ao criar a conexão e o worker monta de novo na varredura para conferir; as duas
 * passam por aqui para a URL ser sempre a mesma, letra por letra.
 */
export function uazapiWebhookUrl(base: string, connectionId: string, secret: string): string {
  return `${base.replace(/\/+$/, "")}/webhooks/uazapi/${connectionId}/${secret}`;
}
