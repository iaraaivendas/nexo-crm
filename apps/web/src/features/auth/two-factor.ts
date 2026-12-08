import { renderSVG } from "uqr";

/**
 * Chave do app autenticador (o `secret` do `otpauth://`), em grupos de 4 para digitar à mão.
 * Devolve "" quando a URI não é válida.
 */
export function secretFromTotpUri(uri: string): string {
  let secret = "";
  try {
    secret = new URL(uri).searchParams.get("secret") ?? "";
  } catch {
    return "";
  }
  const clean = secret.replace(/\s+/g, "").toUpperCase();
  return clean.match(/.{1,4}/g)?.join(" ") ?? "";
}

/** QR em SVG como `data:` URL. Gerado no navegador: o segredo não sai da página. */
export function qrDataUrl(text: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderSVG(text))}`;
}
