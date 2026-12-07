import type { FastifyBaseLogger } from "fastify";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export type SendMail = (mail: Mail) => Promise<void>;

/** Envia pelo Resend; sem chave (desenvolvimento), só registra no log. */
export function createMailer(opts: {
  apiKey: string | null;
  from: string;
  log: Pick<FastifyBaseLogger, "info" | "error">;
}): SendMail {
  return async (mail) => {
    if (!opts.apiKey) {
      opts.log.info({ to: mail.to, subject: mail.subject, text: mail.text }, "e-mail (dev)");
      return;
    }
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${opts.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: opts.from,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
      }),
    });
    if (!res.ok) {
      opts.log.error({ status: res.status, to: mail.to }, "falha ao enviar e-mail");
      throw new Error(`Falha ao enviar e-mail: ${res.status}`);
    }
  };
}
