/** Logo da organização: guardado no armazenamento, servido pela API com a sessão. */

export const MAX_LOGO_BYTES = 1024 * 1024;

/** Chave nova a cada envio: a URL muda e nenhum cache mostra o logo antigo. */
export const logoKey = (organizationId: string, version: string) =>
  `org/${organizationId}/logo/${version}`;

/** `organization.logo` guarda a chave; a interface recebe a rota que serve a imagem. */
export function logoUrl(stored: string | null | undefined): string | null {
  if (!stored?.startsWith("org/")) return null;
  const version = stored.slice(stored.lastIndexOf("/") + 1);
  return `/api/org/logo?v=${version}`;
}

/** Tipo real pelos primeiros bytes (não confia no nome nem no Content-Type do envio). */
export function sniffImage(buf: Uint8Array): string | null {
  const b = Buffer.from(buf);
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (
    b.subarray(0, 4).toString("latin1") === "RIFF" &&
    b.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "image/webp";
  }
  const head = b.subarray(0, 1024).toString("utf8").trimStart().toLowerCase();
  if ((head.startsWith("<svg") || head.startsWith("<?xml")) && head.includes("<svg")) {
    return "image/svg+xml";
  }
  return null;
}
