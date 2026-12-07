import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addDays,
  dayLabel,
  diffDays,
  isDayKey,
  mondayOf,
  rangeToApi,
  todayKey,
  weekday,
} from "./dates.ts";
import { setTimeZone } from "./format.ts";

describe("dates", () => {
  beforeEach(() => {
    setTimeZone("America/Sao_Paulo");
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("usa o dia do fuso da organização", () => {
    // 02:30 UTC do dia 8 ainda é dia 7 em São Paulo (UTC−3)
    vi.setSystemTime(new Date("2026-12-08T02:30:00.000Z"));
    expect(todayKey()).toBe("2026-12-07");
  });

  it("soma e subtrai dias atravessando meses", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-12-01", -1)).toBe("2026-11-30");
    expect(diffDays("2026-12-07", "2026-11-08")).toBe(29);
  });

  it("acha a segunda-feira da semana", () => {
    expect(weekday("2026-12-07")).toBe(1);
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
  });

  it("converte o intervalo inclusivo para ISO com fim exclusivo", () => {
    expect(rangeToApi("2026-12-01", "2026-12-07")).toEqual({
      from: "2026-12-01T03:00:00.000Z",
      to: "2026-12-08T03:00:00.000Z",
    });
  });

  it("valida e rotula o dia", () => {
    expect(isDayKey("2026-12-07")).toBe(true);
    expect(isDayKey("07/12/2026")).toBe(false);
    expect(dayLabel("2026-12-03")).toBe("3 dez");
  });
});
