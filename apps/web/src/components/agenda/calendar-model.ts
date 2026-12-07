import type { Appointment, Location, TimeRange } from "../../features/agenda/types.ts";
import {
  addDays,
  type DayKey,
  diffDays,
  mondayOf,
  startOfDayIso,
  weekday,
} from "../../lib/dates.ts";
import { dayKey, formatLongDay, zonedParts } from "../../lib/format.ts";
import type { AgendaView } from "../../lib/search.ts";

/** Altura de uma hora na grade (layout Agenda: 64 px). */
export const HOUR_PX = 64;
/** Período padrão da vista em lista quando a URL não traz `from`/`to`. */
export const LIST_DAYS = 14;

const MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));
export const WEEKDAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const WEEKDAYS_LONG = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

function ymd(key: DayKey): [number, number, number] {
  const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
  return [y, m, d];
}
const pad = (n: number) => String(n).padStart(2, "0");

/** Primeiro dia do mês do dia. */
export function monthStart(key: DayKey): DayKey {
  const [y, m] = ymd(key);
  return `${y}-${pad(m)}-01`;
}

/** Soma meses mantendo o dia (limitado ao fim do mês). */
export function addMonths(key: DayKey, n: number): DayKey {
  const [y, m, d] = ymd(key);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
}

/** Dias visíveis [from, to] (inclusivos) de cada vista. */
export function viewRange(
  view: AgendaView,
  date: DayKey,
  from?: DayKey,
  to?: DayKey,
): { from: DayKey; to: DayKey } {
  if (view === "dia") return { from: date, to: date };
  if (view === "semana") {
    const mon = mondayOf(date);
    return { from: mon, to: addDays(mon, 6) };
  }
  if (view === "mes") {
    const first = monthStart(date);
    const last = addDays(addMonths(first, 1), -1);
    return { from: mondayOf(first), to: addDays(mondayOf(last), 6) };
  }
  if (from && to && diffDays(to, from) >= 0) return { from, to };
  return { from: date, to: addDays(date, LIST_DAYS - 1) };
}

/** Lista de dias de `from` a `to`. */
export function daysBetween(from: DayKey, to: DayKey): DayKey[] {
  const n = diffDays(to, from);
  return Array.from({ length: Math.max(0, n + 1) }, (_, i) => addDays(from, i));
}

/** Próxima/anterior página da vista (setas do cabeçalho). */
export function shiftDate(view: AgendaView, date: DayKey, dir: 1 | -1): DayKey {
  if (view === "dia") return addDays(date, dir);
  if (view === "semana") return addDays(date, 7 * dir);
  if (view === "mes") return addMonths(date, dir);
  return addDays(date, LIST_DAYS * dir);
}

/** "3 dez" ou "3 dez 2026" */
function short(key: DayKey, withYear = false): string {
  const [y, m, d] = ymd(key);
  return `${d} ${MONTHS_SHORT[m - 1]}${withYear ? ` ${y}` : ""}`;
}

/** Título do período: "Segunda, 7 de dezembro", "30 nov – 6 dez 2026", "Dezembro 2026". */
export function rangeTitle(view: AgendaView, date: DayKey, from: DayKey, to: DayKey): string {
  if (view === "dia") return formatLongDay(startOfDayIso(date));
  if (view === "mes") {
    const [y, m] = ymd(date);
    const name = MONTHS[m - 1] ?? "";
    return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
  }
  const [fy, fm] = ymd(from);
  const [ty, tm] = ymd(to);
  if (fy === ty && fm === tm) return `${ymd(from)[2]} – ${short(to, true)}`;
  return `${short(from, fy !== ty)} – ${short(to, true)}`;
}

/** "qui, 3 dez" a partir do DayKey. */
export function shortDay(key: DayKey): string {
  return `${(WEEKDAYS_SHORT[weekday(key)] ?? "").toLowerCase()}, ${short(key)}`;
}

/** "HH:mm" → minutos do dia. */
export function hmToMin(hm: string): number {
  return Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
}
/** minutos do dia → "HH:mm" */
export function minToHm(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

/** Minuto do dia (no fuso da organização) em que o instante cai. */
export function minuteOfDay(iso: string): number {
  const p = zonedParts(iso);
  return p.hour * 60 + p.minute;
}

/** Item posicionado na coluna do dia, com a faixa lateral quando há sobreposição. */
export interface Placed<T> {
  item: T;
  start: number;
  end: number;
  lane: number;
  lanes: number;
}

/**
 * Distribui itens sobrepostos em faixas lado a lado: cada grupo de itens que se
 * encostam no tempo divide a largura pelo maior número de faixas em uso.
 */
export function placeInLanes<T>(
  items: T[],
  span: (item: T) => { start: number; end: number },
): Placed<T>[] {
  const sorted = items
    .map((item) => ({ item, ...span(item) }))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Placed<T>[] = [];
  let group: Placed<T>[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -1;
  const flush = () => {
    for (const p of group) p.lanes = laneEnds.length;
    out.push(...group);
    group = [];
    laneEnds = [];
  };
  for (const s of sorted) {
    if (group.length && s.start >= groupEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= s.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(s.end);
    } else laneEnds[lane] = s.end;
    group.push({ ...s, lane, lanes: 1 });
    groupEnd = Math.max(groupEnd, s.end);
  }
  flush();
  return out;
}

/** Faixas de funcionamento do dia: de uma unidade, ou a união de todas. */
export function openRanges(locations: Location[], day: DayKey, locationId?: string): TimeRange[] {
  const key = String(weekday(day)) as keyof Location["openingHours"];
  const list = locations
    .filter((l) => !locationId || l.id === locationId)
    .flatMap((l) => l.openingHours[key] ?? [])
    .map((r) => ({ start: hmToMin(r.start), end: hmToMin(r.end) }))
    .sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number }[] = [];
  for (const r of list) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  return merged.map((r) => ({ start: minToHm(r.start), end: minToHm(r.end) }));
}

/** Trechos fechados entre `startMin` e `endMin`, para sombrear a grade. */
export function closedRanges(open: TimeRange[], startMin: number, endMin: number) {
  const out: { start: number; end: number }[] = [];
  let cur = startMin;
  for (const r of open) {
    const s = Math.max(hmToMin(r.start), startMin);
    const e = Math.min(hmToMin(r.end), endMin);
    if (s > cur) out.push({ start: cur, end: s });
    cur = Math.max(cur, e);
  }
  if (cur < endMin) out.push({ start: cur, end: endMin });
  return out;
}

/**
 * Horas exibidas na grade: do primeiro horário de abertura ao último fechamento
 * das unidades (padrão 8h–19h), esticando para caber agendamentos fora disso.
 */
export function hourBounds(
  locations: Location[],
  items: { startsAt: string; durationMin: number }[],
): { startHour: number; endHour: number } {
  let start = Number.POSITIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  for (const l of locations) {
    for (const ranges of Object.values(l.openingHours)) {
      for (const r of ranges ?? []) {
        start = Math.min(start, hmToMin(r.start));
        end = Math.max(end, hmToMin(r.end));
      }
    }
  }
  if (!Number.isFinite(start)) {
    start = 8 * 60;
    end = 19 * 60;
  }
  for (const a of items) {
    const s = minuteOfDay(a.startsAt);
    start = Math.min(start, s);
    end = Math.max(end, Math.min(24 * 60, s + a.durationMin));
  }
  return { startHour: Math.floor(start / 60), endHour: Math.min(24, Math.ceil(end / 60)) };
}

/** Texto curto do horário de uma unidade: "seg–sex 9h–19h, sáb 9h–13h". */
export function hoursSummary(location: Location): string {
  const h = (hm: string) => (hm.endsWith(":00") ? `${Number(hm.slice(0, 2))}h` : hm);
  const label = (wd: number) => WEEKDAYS_SHORT[wd]?.toLowerCase() ?? "";
  const groups: { first: number; last: number; at: number; text: string }[] = [];
  [1, 2, 3, 4, 5, 6, 0].forEach((wd, at) => {
    const text = (location.openingHours[String(wd) as keyof Location["openingHours"]] ?? [])
      .map((r) => `${h(r.start)}–${h(r.end)}`)
      .join(" e ");
    if (!text) return;
    const g = groups[groups.length - 1];
    if (g && g.text === text && g.at === at - 1) {
      g.last = wd;
      g.at = at;
    } else groups.push({ first: wd, last: wd, at, text });
  });
  if (!groups.length) return "fechada todos os dias";
  return groups
    .map((g) =>
      g.first === g.last
        ? `${label(g.first)} ${g.text}`
        : `${label(g.first)}–${label(g.last)} ${g.text}`,
    )
    .join(", ");
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Lê o pedido de agendamento da Ana ("Quinta à tarde, Centro") e sugere dia,
 * hora e unidade: o próximo dia da semana citado (a partir de amanhã), 9h de
 * manhã, 14h à tarde, 18h à noite, ou a hora escrita ("às 15h", "15:30").
 */
export function parsePreReserva(
  text: string,
  today: DayKey,
  locations: Location[],
): { date?: DayKey; time?: string; locationId?: string } {
  const t = norm(text);
  const out: { date?: DayKey; time?: string; locationId?: string } = {};
  const wd = WEEKDAYS_LONG.findIndex((w) => new RegExp(`\\b${norm(w)}`).test(t));
  if (wd >= 0) {
    const ahead = (wd - weekday(today) + 7) % 7 || 7;
    out.date = addDays(today, ahead);
  } else if (/\bamanha\b/.test(t)) out.date = addDays(today, 1);
  const hm = t.match(/\b([01]?\d|2[0-3])(?:h|:)([0-5]\d)?\b/);
  if (hm) out.time = `${pad(Number(hm[1]))}:${hm[2] ?? "00"}`;
  else if (/manha/.test(t)) out.time = "09:00";
  else if (/tarde/.test(t)) out.time = "14:00";
  else if (/noite/.test(t)) out.time = "18:00";
  const loc = locations.find((l) => t.includes(norm(l.name)));
  if (loc) out.locationId = loc.id;
  return out;
}

/** Agendamentos de cada dia (chave = DayKey do início). */
export function byDay(items: Appointment[]): Map<DayKey, Appointment[]> {
  const map = new Map<DayKey, Appointment[]>();
  for (const a of items) {
    const k = dayKey(a.startsAt);
    const list = map.get(k);
    if (list) list.push(a);
    else map.set(k, [a]);
  }
  return map;
}

/** "1 h 30", "45 min" */
export function durationLabel(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m}` : `${h} h`;
}
