import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Segredo novo para a URL do webhook de uma conexão: 32 bytes aleatórios em base64url. */
export function newWebhookSecret(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Compara dois segredos em tempo constante. Os dois passam por SHA-256 antes, então o tamanho
 * do segredo guardado não vaza pelo tempo de resposta.
 */
export function sameSecret(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}
