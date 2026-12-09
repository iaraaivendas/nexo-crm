import { describe, expect, it } from "vitest";
import { validateCreateDeal } from "./create-deal-schema.ts";
import { formatPhoneBR, formatRelative, maskPhoneInput, parseBRL } from "./format.ts";
import { columnTotals, filterDeals, funilReducer, splitStages } from "./funil-state.ts";
import { INITIAL_DEALS, PIPELINES } from "./mock-data.ts";

const ana = PIPELINES[0] as (typeof PIPELINES)[number];

describe("format", () => {
  it("tempo relativo", () => {
    const now = Date.parse("2026-12-09T15:00:00Z");
    expect(formatRelative("2026-12-09T15:00:20Z", now)).toBe("agora");
    expect(formatRelative("2026-12-09T14:55:00Z", now)).toBe("há 5 min");
    expect(formatRelative("2026-12-09T12:00:00Z", now)).toBe("há 3 h");
    expect(formatRelative("2026-12-07T15:00:00Z", now)).toBe("há 2 d");
  });

  it("telefone BR", () => {
    expect(formatPhoneBR("(51) 99623-3390")).toBe("+55 51 99623-3390");
    expect(formatPhoneBR("5551996233390")).toBe("+55 51 99623-3390");
    expect(formatPhoneBR("5133334444")).toBe("+55 51 3333-4444");
    expect(formatPhoneBR("123")).toBeNull();
    expect(maskPhoneInput("51996233390")).toBe("(51) 99623-3390");
  });

  it("valor em reais", () => {
    expect(parseBRL("1.200,50")).toBe(1200.5);
    expect(parseBRL("R$ 450")).toBe(450);
    expect(parseBRL("")).toBeNull();
    expect(parseBRL("abc")).toBeNaN();
  });
});

describe("funil", () => {
  it("separa fases seguintes e anteriores para o Mover card", () => {
    const { next, previous } = splitStages(ana.stages, "s_qual");
    expect(previous.map((s) => s.key)).toEqual(["novo", "informado"]);
    expect(next[0]?.key).toBe("pre_reservado");
    expect(next).toHaveLength(5);
  });

  it("mover card troca a fase e registra no histórico", () => {
    const deal = INITIAL_DEALS.find((d) => d.stageId === "s_novo");
    if (!deal) throw new Error("seed sem card em Novo");
    const after = funilReducer(INITIAL_DEALS, {
      type: "move",
      dealId: deal.id,
      stageId: "s_inf",
      author: "user:u_lucas",
      at: "2026-12-09T15:00:00Z",
    });
    const moved = after.find((d) => d.id === deal.id);
    expect(moved?.stageId).toBe("s_inf");
    expect(moved?.enteredStageAt).toBe("2026-12-09T15:00:00Z");
    expect(moved?.history[0]).toMatchObject({ stageId: "s_inf", author: "user:u_lucas" });
  });

  it("mover para a mesma fase não muda nada", () => {
    const deal = INITIAL_DEALS[0];
    if (!deal) throw new Error("seed vazio");
    const after = funilReducer(INITIAL_DEALS, {
      type: "move",
      dealId: deal.id,
      stageId: deal.stageId,
      author: "x",
      at: "y",
    });
    expect(after.find((d) => d.id === deal.id)).toBe(deal);
  });

  it("filtra por busca, telefone e responsável dentro do funil", () => {
    const empty = { query: "", assignedTo: null, tag: null };
    expect(filterDeals(INITIAL_DEALS, ana, empty).every((d) => d.pipelineId === "p_ana")).toBe(
      true,
    );
    expect(
      filterDeals(INITIAL_DEALS, ana, { ...empty, query: "carla" }).map((d) => d.title),
    ).toEqual(["Carla Nunes"]);
    expect(filterDeals(INITIAL_DEALS, ana, { ...empty, query: "0108" })).toHaveLength(1);
    expect(
      filterDeals(INITIAL_DEALS, ana, { ...empty, assignedTo: "u_alessandra" }).every(
        (d) => d.assignedTo === "u_alessandra",
      ),
    ).toBe(true);
  });

  it("soma por coluna ignora cards sem valor", () => {
    const novo = INITIAL_DEALS.filter((d) => d.stageId === "s_inf");
    expect(columnTotals(novo)).toEqual({ count: 2, sum: 1650 });
  });
});

describe("criar card", () => {
  const base = {
    title: "Ana Souza",
    contactName: "Ana Souza",
    phone: "(51) 99999-0000",
    stageId: "s_novo",
    value: "",
    assignedTo: "",
    procedimento: "",
    observacoes: "",
  };

  it("aceita o mínimo e normaliza telefone e valor", () => {
    const r = validateCreateDeal({ ...base, value: "1.500,00" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.phone).toBe("+55 51 99999-0000");
      expect(r.data.value).toBe(1500);
      expect(r.data.assignedTo).toBeNull();
    }
  });

  it("aponta campos obrigatórios e valor inválido", () => {
    const r = validateCreateDeal({ ...base, contactName: " ", phone: "12", value: "abc" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["contactName", "phone", "value"]);
  });
});
