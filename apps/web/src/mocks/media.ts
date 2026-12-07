/** Mídias geradas no navegador para o modo mock: imagem SVG, áudio WAV, PDF mínimo e QR falso. */
import { mulberry32 } from "./seed.ts";

function b64(s: string): string {
  let bin = "";
  for (const byte of new TextEncoder().encode(s)) bin += String.fromCharCode(byte);
  return btoa(bin);
}

let image: string | null = null;
export function imageDataUrl(): string {
  if (image) return image;
  const rand = mulberry32(7);
  let dots = "";
  for (let i = 0; i < 60; i++) {
    const x = Math.round(rand() * 480);
    const y = Math.round(rand() * 360);
    const r = (1 + rand() * 5).toFixed(1);
    dots += `<circle cx="${x}" cy="${y}" r="${r}" fill="#B98A6E" opacity="${(0.15 + rand() * 0.35).toFixed(2)}"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360"><defs><radialGradient id="g" cx="45%" cy="40%" r="75%"><stop offset="0" stop-color="#F3D9C6"/><stop offset="1" stop-color="#D9AE92"/></radialGradient></defs><rect width="480" height="360" fill="url(#g)"/>${dots}</svg>`;
  image = `data:image/svg+xml;base64,${b64(svg)}`;
  return image;
}

let audio: string | null = null;
/** WAV mono 8 kHz, 8 bits, com um tom suave que sobe e desce (só para o player funcionar). */
export function audioDataUrl(seconds = 6): string {
  if (audio) return audio;
  const rate = 8000;
  const n = rate * seconds;
  const bytes = new Uint8Array(44 + n);
  const view = new DataView(bytes.buffer);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i);
  };
  str(0, "RIFF");
  view.setUint32(4, 36 + n, true);
  str(8, "WAVE");
  str(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  str(36, "data");
  view.setUint32(40, n, true);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const env = 0.25 * (0.5 + 0.5 * Math.sin(t * 2.4));
    bytes[44 + i] =
      128 + Math.round(127 * env * Math.sin(2 * Math.PI * (180 + 40 * Math.sin(t)) * t));
  }
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  audio = `data:audio/wav;base64,${btoa(bin)}`;
  return audio;
}

let pdf: string | null = null;
export function pdfDataUrl(): string {
  if (pdf) return pdf;
  const text = "Orcamento - Harmonizacao facial (documento ficticio do modo mock)";
  const content = `BT /F1 14 Tf 60 760 Td (${text}) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  pdf = `data:application/pdf;base64,${btoa(out)}`;
  return pdf;
}

/** QR de mentira (não abre nada): grade aleatória com os três marcadores de canto. */
export function fakeQr(seed: number): string {
  const rand = mulberry32(seed);
  const size = 25;
  const cell = 8;
  let rects = "";
  const finder = (x: number, y: number) => {
    rects += `<rect x="${x * cell}" y="${y * cell}" width="${7 * cell}" height="${7 * cell}" fill="#1B2A2E"/>`;
    rects += `<rect x="${(x + 1) * cell}" y="${(y + 1) * cell}" width="${5 * cell}" height="${5 * cell}" fill="#fff"/>`;
    rects += `<rect x="${(x + 2) * cell}" y="${(y + 2) * cell}" width="${3 * cell}" height="${3 * cell}" fill="#1B2A2E"/>`;
  };
  const inFinder = (x: number, y: number) =>
    (x < 8 && y < 8) || (x > size - 9 && y < 8) || (x < 8 && y > size - 9);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (inFinder(x, y)) continue;
      if (rand() < 0.48)
        rects += `<rect x="${x * cell}" y="${y * cell}" width="${cell}" height="${cell}" fill="#1B2A2E"/>`;
    }
  }
  finder(0, 0);
  finder(size - 7, 0);
  finder(0, size - 7);
  const px = size * cell;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${px + 32}" height="${px + 32}" viewBox="-16 -16 ${px + 32} ${px + 32}"><rect x="-16" y="-16" width="${px + 32}" height="${px + 32}" fill="#fff"/>${rects}</svg>`;
  return `data:image/svg+xml;base64,${b64(svg)}`;
}
