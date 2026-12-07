import { TZDate } from "@date-fns/tz";
import { dayKey, getTimeZone } from "./format.ts";

/** Dia no calendário da organização, "YYYY-MM-DD". */
export type DayKey = string;

export function todayKey(): DayKey {
  return dayKey(Date.now());
}

function parts(key: DayKey): [number, number, number] {
  const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
  return [y, m, d];
}

export function addDays(key: DayKey, n: number): DayKey {
  const [y, m, d] = parts(key);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export function diffDays(a: DayKey, b: DayKey): number {
  const [ay, am, ad] = parts(a);
  const [by, bm, bd] = parts(b);
  return Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / 86_400_000);
}

/** Meia-noite do dia no fuso da organização, em ISO UTC (com "Z", como pede o contrato). */
export function startOfDayIso(key: DayKey): string {
  const [y, m, d] = parts(key);
  return new Date(new TZDate(y, m - 1, d, getTimeZone()).getTime()).toISOString();
}

/** Instante ISO de um dia + "HH:mm" no fuso da organização. */
export function zonedIso(key: DayKey, hm: string): string {
  const [y, m, d] = parts(key);
  const [h = 0, mi = 0] = hm.split(":").map(Number);
  return new Date(new TZDate(y, m - 1, d, h, mi, getTimeZone()).getTime()).toISOString();
}

/** Dia da semana (0 = domingo) de um DayKey. */
export function weekday(key: DayKey): number {
  const [y, m, d] = parts(key);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Segunda-feira da semana do dia. */
export function mondayOf(key: DayKey): DayKey {
  return addDays(key, -((weekday(key) + 6) % 7));
}

/** Intervalo de dias [from, to] inclusivo → parâmetros `from`/`to` da API (fim exclusivo). */
export function rangeToApi(from: DayKey, to: DayKey): { from: string; to: string } {
  return { from: startOfDayIso(from), to: startOfDayIso(addDays(to, 1)) };
}

export function isDayKey(v: unknown): v is DayKey {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

const monthShort = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];
/** "3 dez" a partir do DayKey (sem passar por fuso) */
export function dayLabel(key: DayKey): string {
  const [, m, d] = parts(key);
  return `${d} ${monthShort[m - 1]}`;
}
