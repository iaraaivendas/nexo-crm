/**
 * Leitura dos arquivos da tela de importação (contatos em CSV e histórico do WhatsApp). Roda
 * no navegador, para mapear colunas e escolher nomes, e na API, que reprocessa o mesmo texto.
 * Nada aqui grava ou registra o conteúdo: o arquivo é processado e descartado.
 */

export interface DecodedFile {
  text: string;
  encoding: "utf-8" | "windows-1252";
}

/** UTF-8 quando o arquivo é UTF-8 válido; senão Windows-1252 (planilha salva no Excel). */
export function decodeImportFile(bytes: Uint8Array): DecodedFile {
  let text: string;
  let encoding: DecodedFile["encoding"] = "utf-8";
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
    encoding = "windows-1252";
  }
  return { text: text.replace(/^\uFEFF/, ""), encoding };
}

export interface CsvTable {
  delimiter: "," | ";";
  headers: string[];
  /** `line` é a linha do arquivo onde o registro começa (o cabeçalho é a linha 1). */
  rows: { line: number; cells: string[] }[];
}

function detectDelimiter(text: string): "," | ";" {
  let commas = 0;
  let semicolons = 0;
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && ch === ",") commas++;
    else if (!quoted && ch === ";") semicolons++;
  }
  return semicolons > commas ? ";" : ",";
}

/** CSV com aspas duplas, separado por `,` ou `;`, com quebras de linha CRLF, LF ou CR. */
export function parseCsvTable(input: string): CsvTable {
  const text = input.replace(/^\uFEFF/, "");
  const delimiter = detectDelimiter(text);
  const records: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRecord = () => {
    cells.push(cell);
    if (cells.some((c) => c.trim() !== "")) records.push({ line: start, cells });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else {
        if (ch === "\r" && text[i + 1] === "\n") {
          cell += "\n";
          i++;
          line++;
        } else if (ch === "\n" || ch === "\r") {
          cell += "\n";
          line++;
        } else cell += ch;
      }
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      cells.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRecord();
      line++;
      start = line;
    } else cell += ch;
  }
  if (cell !== "" || cells.length) endRecord();
  const [head, ...rows] = records;
  return {
    delimiter,
    headers: head ? head.cells.map((h) => h.trim()) : [],
    rows,
  };
}

/** Tags numa célula: separadas por vírgula, ponto e vírgula ou barra vertical. */
export function splitTags(value: string): string[] {
  const out: string[] = [];
  for (const raw of value.split(/[,;|]/)) {
    const tag = raw.trim();
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out;
}

export interface LocalDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function validLocal(d: LocalDateTime): boolean {
  const probe = new Date(Date.UTC(d.year, d.month - 1, d.day, d.hour, d.minute, d.second));
  return (
    probe.getUTCFullYear() === d.year &&
    probe.getUTCMonth() === d.month - 1 &&
    probe.getUTCDate() === d.day &&
    d.hour < 24 &&
    d.minute < 60 &&
    d.second < 60
  );
}

/** Um formatador por fuso: montar um é caro, e o arquivo grande converte milhares de horários. */
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

function exactOffsetMinutes(at: number, timeZone: string): number {
  const parts = Object.fromEntries(
    formatterFor(timeZone)
      .formatToParts(new Date(at))
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((asUtc - Math.floor(at / 1000) * 1000) / 60_000);
}

/**
 * O fuso só muda na troca de horário, meses depois da anterior: quando o começo e o fim do dia
 * concordam, a diferença vale para o dia todo. Guardar por dia tira a conta cara de cada mensagem.
 */
const DAY_MS = 86_400_000;
const MAX_CACHED_DAYS = 50_000;
const offsetsByZone = new Map<string, Map<number, number>>();
function offsetMinutes(at: number, timeZone: string): number {
  let days = offsetsByZone.get(timeZone);
  if (!days) {
    days = new Map();
    offsetsByZone.set(timeZone, days);
  }
  const day = Math.floor(at / DAY_MS);
  const cached = days.get(day);
  if (cached !== undefined) return cached;
  const start = exactOffsetMinutes(day * DAY_MS, timeZone);
  if (start !== exactOffsetMinutes(day * DAY_MS + DAY_MS - 1000, timeZone)) {
    return exactOffsetMinutes(at, timeZone);
  }
  if (days.size >= MAX_CACHED_DAYS) days.clear();
  days.set(day, start);
  return start;
}

/** O instante de um horário escrito no relógio local do fuso. */
export function localToUtc(d: LocalDateTime, timeZone: string): Date {
  const guess = Date.UTC(d.year, d.month - 1, d.day, d.hour, d.minute, d.second);
  const first = guess - offsetMinutes(guess, timeZone) * 60_000;
  // Reconfere perto de troca de horário de verão.
  return new Date(guess - offsetMinutes(first, timeZone) * 60_000);
}

const ISO_LIKE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;
const BR_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

/**
 * Data da coluna `data` do CSV de histórico: formato do Postgres ou ISO (com ou sem fuso) e
 * dia/mês/ano. Sem fuso, vale o horário local da organização. Devolve null se não entender.
 */
export function parseImportDateTime(value: string, timeZone: string): Date | null {
  const s = value.trim();
  const iso = ISO_LIKE.exec(s);
  if (iso) {
    const d: LocalDateTime = {
      year: Number(iso[1]),
      month: Number(iso[2]),
      day: Number(iso[3]),
      hour: Number(iso[4]),
      minute: Number(iso[5]),
      second: Number(iso[6] ?? 0),
    };
    if (!validLocal(d)) return null;
    const ms = iso[7] ? Number(`0.${iso[7]}`) * 1000 : 0;
    const zone = iso[8];
    if (!zone) return new Date(localToUtc(d, timeZone).getTime() + Math.floor(ms));
    let offset = 0;
    if (zone.toUpperCase() !== "Z") {
      const sign = zone.startsWith("-") ? -1 : 1;
      const digits = zone.slice(1).replace(":", "");
      offset = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2) || 0));
    }
    const utc = Date.UTC(d.year, d.month - 1, d.day, d.hour, d.minute, d.second);
    return new Date(utc - offset * 60_000 + Math.floor(ms));
  }
  const br = BR_DATE.exec(s);
  if (br) {
    const year = Number(br[3]);
    const d: LocalDateTime = {
      year: year < 100 ? 2000 + year : year,
      month: Number(br[2]),
      day: Number(br[1]),
      hour: Number(br[4]),
      minute: Number(br[5]),
      second: Number(br[6] ?? 0),
    };
    return validLocal(d) ? localToUtc(d, timeZone) : null;
  }
  return null;
}

export interface WhatsappEntry {
  /** Linha do arquivo onde a mensagem começa. */
  line: number;
  author: string;
  /** Horário do aparelho que exportou, sem fuso. */
  at: LocalDateTime;
  text: string;
  /** Foto, áudio, vídeo ou documento que a exportação não trouxe. */
  media: boolean;
}

export interface WhatsappExport {
  entries: WhatsappEntry[];
  /** Avisos do sistema ignorados (criptografia, mensagem apagada, ligação perdida…). */
  system: number;
  invalid: { line: number; reason: string }[];
  /** Nomes que escreveram, na ordem em que aparecem. */
  authors: string[];
}

const INVISIBLE = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
// Android: "27/12/2026 14:05 - Nome: texto". iPhone: "[27/12/2026, 14:05:32] Nome: texto".
const HEADER =
  /^\[?(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AaPp])\.?\s?[Mm]\.?)?\]?\s*(?:-\s+)?(.*)$/;
const MEDIA = [
  /^<?(m[íi]dia oculta|media omitted)>?$/i,
  /^<?(anexado|attached):.*>?$/i,
  /\(arquivo anexado\)$/i,
  /^(imagem|foto|[áa]udio|v[íi]deo|figurinha|gif|documento|sticker|image|audio|video|document)\s+(ocultad[oa]|omitid[oa]|omitted)$/i,
];
const SYSTEM = [
  /criptografia de ponta a ponta/i,
  /end-to-end encrypted/i,
  /^(mensagem apagada|esta mensagem foi apagada\.?|voc[êe] apagou esta mensagem\.?|this message was deleted\.?|you deleted this message\.?)$/i,
  /^(liga[çc][ãa]o|chamada) de (voz|v[íi]deo) perdida/i,
  /^missed (voice|video) call/i,
];
const EDITED = /\s*<(esta mensagem foi editada|this message was edited)>$/i;

/** Exportação "Conversa do WhatsApp com …" (.txt), do Android ou do iPhone. */
export function parseWhatsappExport(input: string): WhatsappExport {
  const lines = input.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  const entries: WhatsappEntry[] = [];
  const invalid: { line: number; reason: string }[] = [];
  const authors: string[] = [];
  let system = 0;
  let current: WhatsappEntry | null = null;
  /** A linha anterior abriu um aviso do sistema: o que vier sem data é a continuação dele. */
  let inSystem = false;

  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/^[\u200E\u200F]+/, "");
    const m = HEADER.exec(line);
    if (!m) {
      if (current) current.text += `\n${raw}`;
      else if (!inSystem && raw.trim() !== "") {
        invalid.push({ line: lineNo, reason: "Linha fora do formato da exportação" });
      }
      return;
    }
    let hour = Number(m[4]);
    const half = m[7]?.toLowerCase();
    if (half === "p" && hour < 12) hour += 12;
    if (half === "a" && hour === 12) hour = 0;
    const year = Number(m[3]);
    const at: LocalDateTime = {
      year: year < 100 ? 2000 + year : year,
      month: Number(m[2]),
      day: Number(m[1]),
      hour,
      minute: Number(m[5]),
      second: Number(m[6] ?? 0),
    };
    current = null;
    inSystem = false;
    if (!validLocal(at)) {
      invalid.push({ line: lineNo, reason: "Data inválida" });
      return;
    }
    const rest = m[8] ?? "";
    const sep = rest.indexOf(": ");
    if (sep <= 0) {
      system++;
      inSystem = true;
      return;
    }
    const author = rest.slice(0, sep).replace(INVISIBLE, "").trim();
    const body = rest.slice(sep + 2);
    const marked = /^[\u200E\u200F]/.test(body);
    const clean = body.replace(INVISIBLE, "").trim();
    if (MEDIA.some((r) => r.test(clean))) {
      current = { line: lineNo, author, at, text: "", media: true };
    } else if (marked || SYSTEM.some((r) => r.test(clean))) {
      system++;
      inSystem = true;
      return;
    } else {
      current = { line: lineNo, author, at, text: body.replace(EDITED, ""), media: false };
    }
    entries.push(current);
    if (!authors.includes(author)) authors.push(author);
  });

  for (const e of entries) {
    e.text = e.text.replace(EDITED, "").replace(/\s+$/, "");
    if (e.media) e.text = "";
  }
  return { entries, system, invalid, authors };
}
