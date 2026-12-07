import { describe, expect, it } from "vitest";
import { cleanHours, defaultHours, hoursError, nextRange } from "./hours.ts";

describe("horários da unidade", () => {
  it("unidade nova abre de segunda a sexta, 9h às 18h", () => {
    const h = defaultHours();
    expect(Object.keys(h).sort()).toEqual(["1", "2", "3", "4", "5"]);
    expect(h["1"]).toEqual([{ start: "09:00", end: "18:00" }]);
  });

  it("aceita intervalos válidos e separados", () => {
    expect(
      hoursError({
        "1": [
          { start: "09:00", end: "12:00" },
          { start: "13:00", end: "18:00" },
        ],
      }),
    ).toBeNull();
  });

  it("recusa fim antes do início", () => {
    expect(hoursError({ "2": [{ start: "18:00", end: "09:00" }] })).toBe(
      "Terça: o fim (09:00) precisa vir depois do início (18:00).",
    );
  });

  it("recusa intervalos sobrepostos, mesmo fora de ordem", () => {
    expect(
      hoursError({
        "6": [
          { start: "11:00", end: "14:00" },
          { start: "09:00", end: "12:00" },
        ],
      }),
    ).toBe("Sábado: os intervalos 09:00–12:00 e 11:00–14:00 se sobrepõem.");
  });

  it("recusa hora em branco", () => {
    expect(hoursError({ "0": [{ start: "", end: "12:00" }] })).toBe(
      "Domingo: preencha início e fim.",
    );
  });

  it("sugere o próximo intervalo uma hora depois do último", () => {
    expect(nextRange([{ start: "09:00", end: "12:00" }])).toEqual({ start: "13:00", end: "17:00" });
    expect(nextRange([])).toEqual({ start: "09:00", end: "18:00" });
  });

  it("limpa dias fechados e ordena os intervalos", () => {
    expect(
      cleanHours({
        "1": [
          { start: "14:00", end: "18:00" },
          { start: "09:00", end: "12:00" },
        ],
        "2": [],
      }),
    ).toEqual({
      "1": [
        { start: "09:00", end: "12:00" },
        { start: "14:00", end: "18:00" },
      ],
    });
  });
});
