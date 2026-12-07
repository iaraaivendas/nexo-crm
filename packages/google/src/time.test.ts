import { describe, expect, it } from "vitest";
import { startOfLocalDate, toZonedIso, zoneOffsetMinutes } from "./time.ts";

describe("fusos", () => {
  it("escreve o instante no horário local com o deslocamento", () => {
    const at = new Date("2031-03-03T13:00:00.000Z");
    expect(zoneOffsetMinutes(at, "America/Sao_Paulo")).toBe(-180);
    expect(toZonedIso(at, "America/Sao_Paulo")).toBe("2031-03-03T10:00:00-03:00");
    expect(toZonedIso(at, "UTC")).toBe("2031-03-03T13:00:00+00:00");
    expect(toZonedIso(new Date("2031-07-01T12:30:00Z"), "Europe/Lisbon")).toBe(
      "2031-07-01T13:30:00+01:00",
    );
  });

  it("meia-noite local de uma data", () => {
    expect(startOfLocalDate("2031-03-03", "America/Sao_Paulo").toISOString()).toBe(
      "2031-03-03T03:00:00.000Z",
    );
    expect(startOfLocalDate("2031-07-01", "Europe/Lisbon").toISOString()).toBe(
      "2031-06-30T23:00:00.000Z",
    );
  });
});
