import { describe, expect, it } from "vitest";
import type { Location } from "../../features/agenda/types.ts";
import {
  addMonths,
  closedRanges,
  hourBounds,
  hoursSummary,
  openRanges,
  parsePreReserva,
  placeInLanes,
  rangeTitle,
  shiftDate,
  viewRange,
} from "./calendar-model.ts";

const centro: Location = {
  id: "loc_centro",
  name: "Centro",
  address: null,
  openingHours: {
    "1": [{ start: "09:00", end: "19:00" }],
    "2": [{ start: "09:00", end: "19:00" }],
    "3": [{ start: "09:00", end: "19:00" }],
    "4": [{ start: "09:00", end: "19:00" }],
    "5": [{ start: "09:00", end: "19:00" }],
    "6": [{ start: "09:00", end: "13:00" }],
  },
};
const sul: Location = {
  id: "loc_sul",
  name: "Zona Sul",
  address: null,
  openingHours: {
    "2": [
      { start: "08:00", end: "12:00" },
      { start: "13:00", end: "18:00" },
    ],
    "6": [{ start: "09:00", end: "14:00" }],
  },
};

describe("viewRange", () => {
  it("semana vai de segunda a domingo", () => {
    // 2026-12-03 é quinta
    expect(viewRange("semana", "2026-12-03")).toEqual({ from: "2026-11-30", to: "2026-12-06" });
  });
  it("mês cobre semanas inteiras", () => {
    expect(viewRange("mes", "2026-12-15")).toEqual({ from: "2026-11-30", to: "2027-01-03" });
  });
  it("lista usa from/to da URL ou duas semanas", () => {
    expect(viewRange("lista", "2026-12-07", "2026-12-01", "2026-12-03")).toEqual({
      from: "2026-12-01",
      to: "2026-12-03",
    });
    expect(viewRange("lista", "2026-12-07")).toEqual({ from: "2026-12-07", to: "2026-12-20" });
  });
});

describe("navegação", () => {
  it("anda um mês sem passar do último dia", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(shiftDate("mes", "2026-12-15", 1)).toBe("2027-01-15");
    expect(shiftDate("semana", "2026-12-03", -1)).toBe("2026-11-26");
  });
  it("monta o título do período", () => {
    expect(rangeTitle("semana", "2026-12-03", "2026-11-30", "2026-12-06")).toBe(
      "30 nov – 6 dez 2026",
    );
    expect(rangeTitle("semana", "2026-12-08", "2026-12-07", "2026-12-13")).toBe("7 – 13 dez 2026");
    expect(rangeTitle("mes", "2026-12-08", "2026-11-30", "2027-01-03")).toBe("Dezembro 2026");
  });
});

describe("placeInLanes", () => {
  it("põe lado a lado só o que se sobrepõe", () => {
    const placed = placeInLanes(
      [
        { id: "a", s: 540, e: 600 },
        { id: "b", s: 570, e: 630 },
        { id: "c", s: 660, e: 720 },
      ],
      (x) => ({ start: x.s, end: x.e }),
    );
    const by = Object.fromEntries(placed.map((p) => [p.item.id, p]));
    expect(by.a).toMatchObject({ lane: 0, lanes: 2 });
    expect(by.b).toMatchObject({ lane: 1, lanes: 2 });
    expect(by.c).toMatchObject({ lane: 0, lanes: 1 });
  });
});

describe("horário de funcionamento", () => {
  it("une as faixas das unidades e acha os trechos fechados", () => {
    // 2026-12-08 é terça
    const open = openRanges([centro, sul], "2026-12-08");
    expect(open).toEqual([{ start: "08:00", end: "19:00" }]);
    const onlySul = openRanges([centro, sul], "2026-12-08", "loc_sul");
    expect(closedRanges(onlySul, 8 * 60, 19 * 60)).toEqual([
      { start: 720, end: 780 },
      { start: 1080, end: 1140 },
    ]);
    // domingo: tudo fechado
    expect(closedRanges(openRanges([centro], "2026-12-06"), 480, 1140)).toEqual([
      { start: 480, end: 1140 },
    ]);
  });
  it("define as horas da grade pelas unidades", () => {
    expect(hourBounds([centro, sul], [])).toEqual({ startHour: 8, endHour: 19 });
    expect(hourBounds([], [])).toEqual({ startHour: 8, endHour: 19 });
  });
  it("resume o horário da unidade", () => {
    expect(hoursSummary(centro)).toBe("seg–sex 9h–19h, sáb 9h–13h");
    expect(hoursSummary(sul)).toBe("ter 8h–12h e 13h–18h, sáb 9h–14h");
  });
});

describe("parsePreReserva", () => {
  it("sugere o próximo dia citado, o turno e a unidade", () => {
    // 2026-12-07 é segunda
    expect(parsePreReserva("Quinta à tarde, Centro", "2026-12-07", [centro, sul])).toEqual({
      date: "2026-12-10",
      time: "14:00",
      locationId: "loc_centro",
    });
    expect(parsePreReserva("Segunda de manhã, Zona Sul", "2026-12-07", [centro, sul])).toEqual({
      date: "2026-12-14",
      time: "09:00",
      locationId: "loc_sul",
    });
    expect(parsePreReserva("amanhã às 15h30", "2026-12-07", [])).toEqual({
      date: "2026-12-08",
      time: "15:30",
    });
  });
});
