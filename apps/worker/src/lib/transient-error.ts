/**
 * Falha passageira do Postgres: vale tentar de novo (a fila do BullMQ faz isso).
 * 40001 serialização, 40P01 deadlock, 23505 corrida de unicidade com outra fila,
 * 08xxx conexão, 57P01/57P03 banco reiniciando; e erro de rede do driver.
 * Regra de negócio e dado inválido não entram: repetir dá o mesmo resultado.
 */
const TRANSIENT_SQLSTATE = new Set(["40001", "40P01", "23505", "57P01", "57P03"]);
const TRANSIENT_NETWORK = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EPIPE"]);

export function isTransientDbError(error: unknown): boolean {
  // O drizzle embrulha o erro do pg (DrizzleQueryError) e guarda o original em `cause`.
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") {
      if (TRANSIENT_SQLSTATE.has(code) || code.startsWith("08") || TRANSIENT_NETWORK.has(code)) {
        return true;
      }
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
