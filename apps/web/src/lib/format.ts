/** Formatação em pt-BR no fuso da organização. */

let timeZone = "America/Sao_Paulo";

/** Define o fuso usado nas datas (vem de `organization.timezone`). */
export function setTimeZone(tz: string | null | undefined) {
  if (tz) timeZone = tz;
}
export function getTimeZone() {
  return timeZone;
}

const cache = new Map<string, Intl.DateTimeFormat>();
function dtf(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${timeZone}|${JSON.stringify(options)}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("pt-BR", { timeZone, ...options });
    cache.set(key, f);
  }
  return f;
}

function toDate(v: string | number | Date): Date {
  return v instanceof Date ? v : new Date(v);
}

/** "+5551900000001" → "+55 51 90000-0001" */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const d = e164.replace(/\D/g, "");
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) {
    const ddd = d.slice(2, 4);
    const local = d.slice(4);
    const cut = local.length - 4;
    return `+55 ${ddd} ${local.slice(0, cut)}-${local.slice(cut)}`;
  }
  return e164.startsWith("+") ? e164 : `+${d}`;
}

export function initials(name: string): string {
  const parts = name
    .replace(/^(Dra?\.|Sr\.|Sra\.)\s+/i, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase() || "?";
}

export function firstName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (/^Dra?\.$/i.test(parts[0] ?? "")) return parts.slice(0, 2).join(" ");
  return parts[0] ?? name;
}

const intFmt = new Intl.NumberFormat("pt-BR");
export function formatInt(n: number | null | undefined): string {
  return n === null || n === undefined ? "—" : intFmt.format(Math.round(n));
}

const NBSP = new RegExp(String.fromCharCode(160), "g");
const moneyFmt = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});
/** R$ 1.250 */
export function formatMoney(n: number | null | undefined): string {
  return n === null || n === undefined ? "—" : moneyFmt.format(n).replace(NBSP, " ");
}

/** 1.500 · 1.500,50 (milhar com ponto) */
const MONEY_GROUPED = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/;
/** 1500 · 1500,50 */
const MONEY_PLAIN = /^\d+(,\d{1,2})?$/;
/** 1500.50 · 1500.5: um ponto só, com 1 ou 2 casas no fim, é decimal */
const MONEY_DOT_DECIMAL = /^\d+\.\d{1,2}$/;

/**
 * Valor digitado num campo de dinheiro, no jeito brasileiro ("1.500,50", "1500,50", "1500") ou
 * com ponto decimal ("1500.50"). Vazio vira `null` (limpa o valor); o resto é inválido.
 */
export function parseMoney(text: string): { ok: true; value: number | null } | { ok: false } {
  const t = text.trim();
  if (!t) return { ok: true, value: null };
  if (MONEY_GROUPED.test(t) || MONEY_PLAIN.test(t))
    return { ok: true, value: Number(t.replace(/\./g, "").replace(",", ".")) };
  if (MONEY_DOT_DECIMAL.test(t)) return { ok: true, value: Number(t) };
  return { ok: false };
}

/** R$ 46,8 mil · R$ 1,2 mi · R$ 950 */
export function formatMoneyShort(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  if (Math.abs(n) >= 1_000_000)
    return `R$ ${(n / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (Math.abs(n) >= 10_000)
    return `R$ ${(n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return formatMoney(n);
}

export function formatPercent(ratio: number | null | undefined, digits = 0): string {
  if (ratio === null || ratio === undefined) return "—";
  return `${(ratio * 100).toLocaleString("pt-BR", { maximumFractionDigits: digits })}%`;
}

/** 12 s · 5 min · 1 h 20 min · 2 d */
export function formatDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return "—";
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h < 24) return rest ? `${h} h ${rest} min` : `${h} h`;
  const d = Math.round(h / 24);
  return `${d} d`;
}

/** Partes da data no fuso da organização. */
export function zonedParts(v: string | number | Date) {
  const parts = dtf({
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(toDate(v));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")),
    minute: Number(get("minute")),
  };
}

/** "2026-12-07" no fuso da organização */
export function dayKey(v: string | number | Date): string {
  const p = zonedParts(v);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** "14:05" */
export function formatTime(v: string | number | Date): string {
  return dtf({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(toDate(v));
}

/** "3 dez" */
export function formatDayMonth(v: string | number | Date): string {
  return dtf({ day: "numeric", month: "short" })
    .format(toDate(v))
    .replace(".", "")
    .replace(" de ", " ");
}

/** "3 dez 2026" */
export function formatDate(v: string | number | Date): string {
  return dtf({ day: "numeric", month: "short", year: "numeric" })
    .format(toDate(v))
    .replace(/\./g, "")
    .replace(/ de /g, " ");
}

/** "3 dez, 14:05" */
export function formatDateTime(v: string | number | Date): string {
  return `${formatDayMonth(v)}, ${formatTime(v)}`;
}

/** "Quinta, 3 de dezembro" */
export function formatLongDay(v: string | number | Date): string {
  const s = dtf({ weekday: "long", day: "numeric", month: "long" }).format(toDate(v));
  const clean = s.replace("-feira", "");
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/** "qui" */
export function formatWeekdayShort(v: string | number | Date): string {
  return dtf({ weekday: "short" }).format(toDate(v)).replace(".", "");
}

/** Hoje → "09:52"; ontem → "Ontem"; nesta semana → "Seg"; antes → "28 nov". */
export function formatListTime(v: string | number | Date, now = Date.now()): string {
  const k = dayKey(v);
  if (k === dayKey(now)) return formatTime(v);
  if (k === dayKey(now - 86_400_000)) return "Ontem";
  if (now - toDate(v).getTime() < 6 * 86_400_000) {
    const w = formatWeekdayShort(v);
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  return formatDayMonth(v);
}

/** "agora" · "há 5 min" · "há 2 h" · "há 3 d" */
export function formatAgo(v: string | number | Date | null | undefined, now = Date.now()): string {
  if (!v) return "—";
  const s = Math.max(0, (now - toDate(v).getTime()) / 1000);
  if (s < 45) return "agora";
  return `há ${formatDuration(s)}`;
}

/** Versão curta para cards: "agora" · "há 5 min" · "há 2 h" · "há 3 d" */
export function formatAgoShort(
  v: string | number | Date | null | undefined,
  now = Date.now(),
): string {
  if (!v) return "—";
  const s = Math.max(0, (now - toDate(v).getTime()) / 1000);
  if (s < 45) return "agora";
  const m = Math.round(s / 60);
  if (m < 60) return `há ${Math.max(1, m)} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}

/** Minutos desde o instante, para "Aguardando você · 40 min". */
export function formatWaiting(v: string | number | Date, now = Date.now()): string {
  return formatDuration((now - toDate(v).getTime()) / 1000);
}

export function formatBytes(n: number | null | undefined): string {
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}

/** "1 passagem" · "3 passagens" · "nenhuma passagem" (com `none`) */
export function countLabel(
  n: number | null | undefined,
  one: string,
  many: string,
  none?: string,
): string {
  const v = n ?? 0;
  if (v === 0 && none) return none;
  return `${formatInt(v)} ${v === 1 ? one : many}`;
}
