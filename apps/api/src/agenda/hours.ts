import type { OpeningHours, TimeRange, Weekday } from "@nexo/db";

const WEEKDAYS: Record<string, Weekday> = {
  Sun: "0",
  Mon: "1",
  Tue: "2",
  Wed: "3",
  Thu: "4",
  Fri: "5",
  Sat: "6",
};
const formatters = new Map<string, Intl.DateTimeFormat>();

/** Dia da semana e minuto do dia de um instante, no fuso dado. */
export function localSlot(at: Date, timeZone: string): { weekday: Weekday; minutes: number } {
  let fmt = formatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, fmt);
  }
  const parts = fmt.formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return {
    weekday: WEEKDAYS[part("weekday")] ?? "0",
    minutes: Number(part("hour")) * 60 + Number(part("minute")),
  };
}

export const toMinutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

/** Faixas de funcionamento do dia em que o agendamento começa. */
export function hoursOn(hours: OpeningHours, at: Date, timeZone: string): TimeRange[] {
  return hours[localSlot(at, timeZone).weekday] ?? [];
}

/** O agendamento inteiro cabe numa faixa de funcionamento do dia? */
export function insideHours(
  hours: OpeningHours,
  at: Date,
  durationMin: number,
  timeZone: string,
): boolean {
  const { weekday, minutes } = localSlot(at, timeZone);
  const end = minutes + durationMin;
  return (hours[weekday] ?? []).some(
    (r) => minutes >= toMinutes(r.start) && end <= toMinutes(r.end),
  );
}
