export interface Storage {
  readonly driver: "r2" | "local";
  putObject(key: string, body: Uint8Array, contentType: string): Promise<void>;
  /** Conteúdo do objeto (reenvio de mídia); `null` se não existe. */
  getObject(key: string): Promise<{ body: Uint8Array; contentType: string } | null>;
  /** URL temporária de leitura; padrão 15 min. */
  getSignedUrl(key: string, expiresInSeconds?: number): Promise<string>;
}

export const DEFAULT_URL_TTL = 15 * 60;

/** Chave da mídia de uma mensagem no bucket. */
export const mediaKey = (organizationId: string, messageId: string) =>
  `org/${organizationId}/media/${messageId}`;
