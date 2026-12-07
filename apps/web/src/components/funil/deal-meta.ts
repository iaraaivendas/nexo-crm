import type { Deal, Temperature } from "../../features/deals/types.ts";
import type { Pipeline, Stage } from "../../features/pipelines/types.ts";
import { addDays, type DayKey, dayLabel, todayKey } from "../../lib/dates.ts";
import { formatTime, formatWeekdayShort, zonedParts } from "../../lib/format.ts";

/** Cores da temperatura do lead (legenda do layout do Funil). */
export const TEMPERATURE: Record<Temperature, { label: string; color: string }> = {
  quente: { label: "quente", color: "#B4660F" },
  morno: { label: "morno", color: "#C9A227" },
  frio: { label: "frio", color: "#7AA7C7" },
};

export const KIND_LABEL: Record<Stage["kind"], string | null> = {
  open: null,
  won: "ganho",
  lost: "perda",
};

/** Etapas abertas e de ganho viram colunas; as de perda ficam empilhadas na coluna lateral. */
export function splitStages(p: Pipeline): { main: Stage[]; side: Stage[] } {
  const sorted = [...p.stages].sort((a, b) => a.order - b.order);
  return {
    main: sorted.filter((s) => s.kind !== "lost"),
    side: sorted.filter((s) => s.kind === "lost"),
  };
}

export function sumValues(deals: Deal[]): number | null {
  const withValue = deals.filter((d) => d.value !== null);
  if (!withValue.length) return null;
  return withValue.reduce((acc, d) => acc + (d.value ?? 0), 0);
}

/** "Qui 3 · 14:00" */
export function appointmentLabel(iso: string): string {
  const w = formatWeekdayShort(iso);
  return `${w.charAt(0).toUpperCase()}${w.slice(1)} ${zonedParts(iso).day} · ${formatTime(iso)}`;
}

/** Selo principal do card, por prioridade: handoff, Ana atendendo, agendamento, não lidas, origem Ana. */
export function dealBadge(
  d: Deal,
): { tone: "hand" | "ana" | "ok" | "mute"; text: string; icon?: "ana" | "hand" } | null {
  if (d.handoff?.active)
    return { tone: "hand", text: `Handoff → ${d.handoff.to ?? "equipe"}`, icon: "hand" };
  if (d.aiHandling) return { tone: "ana", text: "Ana atendendo", icon: "ana" };
  if (d.nextAppointment && d.nextAppointment.status !== "cancelado")
    return { tone: "ok", text: appointmentLabel(d.nextAppointment.startsAt) };
  if (d.unread > 0)
    return { tone: "mute", text: d.unread === 1 ? "1 não lida" : `${d.unread} não lidas` };
  if (d.origin === "agent") return { tone: "ana", text: "Ana", icon: "ana" };
  return null;
}

/** Linha de apoio: procedimento · unidade (campos da IA) ou o título, quando difere do nome. */
export function dealSubtitle(d: Deal): { main: string; muted?: string } | null {
  const proc = typeof d.fields.procedimento === "string" ? d.fields.procedimento : "";
  const unit = typeof d.fields.unidade === "string" ? d.fields.unidade : "";
  if (proc) return { main: proc, muted: unit || undefined };
  if (d.title && d.title !== d.contact.name) return { main: d.title, muted: unit || undefined };
  if (unit) return { main: unit };
  return null;
}

export type PeriodPreset = "7" | "30" | "90";
export const PERIOD_PRESETS: { value: PeriodPreset; label: string }[] = [
  { value: "7", label: "Últimos 7 dias" },
  { value: "30", label: "Últimos 30 dias" },
  { value: "90", label: "Últimos 90 dias" },
];

export function presetRange(p: PeriodPreset): { from: DayKey; to: DayKey } {
  const to = todayKey();
  return { from: addDays(to, -(Number(p) - 1)), to };
}

/** Rótulo do filtro de período a partir do que está na URL. */
export function periodLabel(from?: DayKey, to?: DayKey): string | null {
  if (!from || !to) return null;
  const preset = PERIOD_PRESETS.find((p) => {
    const r = presetRange(p.value);
    return r.from === from && r.to === to;
  });
  if (preset) return `${preset.value} dias`;
  return from === to ? dayLabel(from) : `${dayLabel(from)} a ${dayLabel(to)}`;
}
