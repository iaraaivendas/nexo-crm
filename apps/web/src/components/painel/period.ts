import { addDays, type DayKey, dayLabel, diffDays, isDayKey, todayKey } from "../../lib/dates.ts";

export type Preset = "hoje" | "7d" | "30d" | "custom";

export const PRESET_LABEL: Record<Preset, string> = {
  hoje: "Hoje",
  "7d": "7 dias",
  "30d": "30 dias",
  custom: "Personalizado",
};

export interface PainelSearch {
  from?: string;
  to?: string;
  pipelineId?: string;
  locationId?: string;
}

export function validatePainelSearch(s: Record<string, unknown>): PainelSearch {
  return {
    from: isDayKey(s.from) ? s.from : undefined,
    to: isDayKey(s.to) ? s.to : undefined,
    pipelineId: typeof s.pipelineId === "string" ? s.pipelineId : undefined,
    locationId: typeof s.locationId === "string" ? s.locationId : undefined,
  };
}

export function rangeOf(search: PainelSearch): { from: DayKey; to: DayKey } {
  const today = todayKey();
  const to = search.to ?? today;
  const from = search.from ?? addDays(to, -29);
  return from <= to ? { from, to } : { from: to, to: from };
}

export function presetOf(range: { from: DayKey; to: DayKey }): Preset {
  if (range.to !== todayKey()) return "custom";
  const days = diffDays(range.to, range.from) + 1;
  if (days === 1) return "hoje";
  if (days === 7) return "7d";
  if (days === 30) return "30d";
  return "custom";
}

export function rangeForPreset(p: Exclude<Preset, "custom">): { from: DayKey; to: DayKey } {
  const to = todayKey();
  const days = p === "hoje" ? 1 : p === "7d" ? 7 : 30;
  return { from: addDays(to, -(days - 1)), to };
}

/** "vs. 30 dias anteriores" · "vs. ontem" */
export function comparisonLabel(range: { from: DayKey; to: DayKey }): string {
  const days = diffDays(range.to, range.from) + 1;
  if (days === 1) return range.to === todayKey() ? "vs. ontem" : "vs. dia anterior";
  return `vs. ${days} dias anteriores`;
}

/** "hoje" · "nos últimos 7 dias" · "de 4 nov a 3 dez" */
export function periodPhrase(range: { from: DayKey; to: DayKey }): string {
  const preset = presetOf(range);
  if (preset === "hoje") return "hoje";
  if (preset === "7d") return "nos últimos 7 dias";
  if (preset === "30d") return "nos últimos 30 dias";
  if (range.from === range.to) return `em ${dayLabel(range.from)}`;
  return `de ${dayLabel(range.from)} a ${dayLabel(range.to)}`;
}

/** Remove chaves vazias para a URL ficar limpa. */
export function cleanSearch<T extends object>(s: T): T {
  return Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined && v !== "")) as T;
}
