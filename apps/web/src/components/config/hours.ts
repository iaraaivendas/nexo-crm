import type { Location, TimeRange } from "../../features/agenda/types.ts";

export type WeekdayKey = "0" | "1" | "2" | "3" | "4" | "5" | "6";
export type Hours = Location["openingHours"];

/** Segunda primeiro, domingo por último, como a clínica lê a semana. */
export const DAY_ORDER: WeekdayKey[] = ["1", "2", "3", "4", "5", "6", "0"];
export const WEEKDAY_LONG: Record<WeekdayKey, string> = {
  "0": "Domingo",
  "1": "Segunda",
  "2": "Terça",
  "3": "Quarta",
  "4": "Quinta",
  "5": "Sexta",
  "6": "Sábado",
};

/** Horário de uma unidade nova: segunda a sexta, 9h às 18h. */
export function defaultHours(): Hours {
  const out: Hours = {};
  for (const d of ["1", "2", "3", "4", "5"] as const) out[d] = [{ start: "09:00", end: "18:00" }];
  return out;
}

const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const valid = (hm: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(hm);

/** Próximo intervalo sugerido depois do último do dia (1 h depois, com 1 h de duração). */
export function nextRange(ranges: TimeRange[]): TimeRange {
  const last = ranges[ranges.length - 1];
  if (!last || !valid(last.end)) return { start: "09:00", end: "18:00" };
  const start = Math.min(toMin(last.end) + 60, 22 * 60);
  const end = Math.min(start + 4 * 60, 23 * 60 + 59);
  const hm = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return { start: hm(start), end: hm(end) };
}

/** Confere cada dia: hora válida, fim depois do início, sem intervalos sobrepostos. */
export function hoursError(hours: Hours): string | null {
  for (const d of DAY_ORDER) {
    const ranges = [...(hours[d] ?? [])];
    for (const r of ranges) {
      if (!valid(r.start) || !valid(r.end)) return `${WEEKDAY_LONG[d]}: preencha início e fim.`;
      if (toMin(r.end) <= toMin(r.start))
        return `${WEEKDAY_LONG[d]}: o fim (${r.end}) precisa vir depois do início (${r.start}).`;
    }
    ranges.sort((a, b) => toMin(a.start) - toMin(b.start));
    for (let i = 1; i < ranges.length; i++) {
      const prev = ranges[i - 1] as TimeRange;
      const cur = ranges[i] as TimeRange;
      if (toMin(cur.start) < toMin(prev.end))
        return `${WEEKDAY_LONG[d]}: os intervalos ${prev.start}–${prev.end} e ${cur.start}–${cur.end} se sobrepõem.`;
    }
  }
  return null;
}

/** Tira dias fechados e ordena os intervalos, para mandar à API. */
export function cleanHours(hours: Hours): Hours {
  const out: Hours = {};
  for (const d of DAY_ORDER) {
    const ranges = hours[d];
    if (ranges?.length) out[d] = [...ranges].sort((a, b) => toMin(a.start) - toMin(b.start));
  }
  return out;
}
