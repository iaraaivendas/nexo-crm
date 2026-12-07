import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setTimeZone } from "../../lib/format.ts";
import {
  cleanSearch,
  comparisonLabel,
  periodPhrase,
  presetOf,
  rangeForPreset,
  rangeOf,
  validatePainelSearch,
} from "./period.ts";

describe("período do Painel", () => {
  beforeEach(() => {
    setTimeZone("America/Sao_Paulo");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-07T15:00:00.000Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("sem datas na URL vale os últimos 30 dias", () => {
    const r = rangeOf({});
    expect(r).toEqual({ from: "2026-11-08", to: "2026-12-07" });
    expect(presetOf(r)).toBe("30d");
    expect(comparisonLabel(r)).toBe("vs. 30 dias anteriores");
  });

  it("reconhece os atalhos e o personalizado", () => {
    expect(presetOf(rangeForPreset("hoje"))).toBe("hoje");
    expect(presetOf(rangeForPreset("7d"))).toBe("7d");
    expect(rangeForPreset("7d")).toEqual({ from: "2026-12-01", to: "2026-12-07" });
    expect(presetOf({ from: "2026-11-01", to: "2026-11-30" })).toBe("custom");
    expect(periodPhrase({ from: "2026-11-01", to: "2026-11-30" })).toBe("de 1 nov a 30 nov");
    expect(comparisonLabel(rangeForPreset("hoje"))).toBe("vs. ontem");
  });

  it("inverte datas trocadas e ignora valores inválidos", () => {
    expect(rangeOf({ from: "2026-12-05", to: "2026-12-01" })).toEqual({
      from: "2026-12-01",
      to: "2026-12-05",
    });
    expect(validatePainelSearch({ from: "ontem", to: "2026-12-07", pipelineId: 3 })).toEqual({
      from: undefined,
      to: "2026-12-07",
      pipelineId: undefined,
      locationId: undefined,
    });
  });

  it("limpa chaves vazias da URL", () => {
    expect(cleanSearch({ from: "2026-12-01", to: undefined, pipelineId: "" })).toEqual({
      from: "2026-12-01",
    });
  });
});
