import { describe, expect, it } from "vitest";
import { formatDuration, formatMoneyShort, formatPhone, initials, parseMoney } from "./format.ts";

describe("format", () => {
  it("formata telefone E.164 brasileiro", () => {
    expect(formatPhone("+5551900000001")).toBe("+55 51 90000-0001");
  });
  it("iniciais ignoram o título", () => {
    expect(initials("Dra. Helena Prado")).toBe("HP");
    expect(initials("Ana")).toBe("A");
  });
  it("durações curtas e longas", () => {
    expect(formatDuration(12)).toBe("12 s");
    expect(formatDuration(300)).toBe("5 min");
    expect(formatDuration(4800)).toBe("1 h 20 min");
  });
  it("valores grandes em mil", () => {
    expect(formatMoneyShort(46_800)).toBe("R$ 46,8 mil");
  });
});

describe("parseMoney", () => {
  it.each([
    ["1.500,50", 1500.5],
    ["1500,50", 1500.5],
    ["1500,5", 1500.5],
    ["1500", 1500],
    ["0", 0],
    ["1.500", 1500],
    ["12.345.678,90", 12345678.9],
    ["1500.50", 1500.5],
    ["1500.5", 1500.5],
    [" 1500,50 ", 1500.5],
  ])("%s vira %d", (text, value) => {
    expect(parseMoney(text)).toEqual({ ok: true, value });
  });

  it("vazio limpa o valor", () => {
    expect(parseMoney("")).toEqual({ ok: true, value: null });
    expect(parseMoney("   ")).toEqual({ ok: true, value: null });
  });

  it.each([
    "abc",
    "1,2,3",
    "1500,505",
    "15.00,00",
    "1.50,00",
    "-10",
    "1e3",
    "R$ 10",
    "1500.",
    ",50",
  ])("%s é inválido", (text) => {
    expect(parseMoney(text)).toEqual({ ok: false });
  });
});
