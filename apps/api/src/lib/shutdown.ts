import type { EventEmitter } from "node:events";

type Closable = {
  close(): Promise<unknown>;
  log: { info(msg: string): void; error(obj: unknown, msg?: string): void };
};

/**
 * SIGTERM/SIGINT (deploy, `docker compose up -d`) fecham o app antes de sair: o Fastify termina
 * as requisições em curso e os hooks onClose fecham filas, tempo real e banco. Um sinal só.
 */
export function installShutdown(
  app: Closable,
  deps: { proc?: EventEmitter; exit?: (code: number) => void } = {},
): void {
  const proc = deps.proc ?? process;
  const exit = deps.exit ?? ((code: number) => process.exit(code));
  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    app.log.info(`${signal}: encerrando`);
    app.close().then(
      () => exit(0),
      (error) => {
        app.log.error(error, "falha ao encerrar");
        exit(1);
      },
    );
  };
  for (const signal of ["SIGTERM", "SIGINT"]) proc.on(signal, () => shutdown(signal));
}
