import { describe, expect, it } from "vitest";
import { formatDuration, formatMoneyShort, formatPhone, initials } from "./format.ts";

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
