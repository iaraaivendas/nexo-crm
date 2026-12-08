import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AgentLeadEventSchema } from "./agent-api.ts";

const base = {
  event_id: "exec-1",
  telefone: "5551996233390",
  status_funil: "novo",
  atualizado_em: "2026-12-07T15:00:00-03:00",
};

describe("AgentLeadEventSchema", () => {
  it("campo opcional vazio do n8n vira null, inclusive dentro do handoff", () => {
    const parsed = AgentLeadEventSchema.parse({
      ...base,
      nome: "",
      procedimento: "   ",
      unidade: "",
      temperatura: "",
      origem: "",
      campanha: "",
      em_handoff: "",
      handoff: { tipo: "", motivo: " ", destino: "" },
      pre_reserva: "",
      opt_in_followup: "",
      campos: "",
    });
    expect(parsed).toMatchObject({
      nome: null,
      procedimento: null,
      unidade: null,
      temperatura: null,
      origem: null,
      campanha: null,
      em_handoff: null,
      handoff: { tipo: null, motivo: null, destino: null },
      pre_reserva: null,
      opt_in_followup: null,
      campos: null,
    });
  });

  it("handoff vazio vira null", () => {
    expect(AgentLeadEventSchema.parse({ ...base, handoff: "" }).handoff).toBeNull();
  });

  it("obrigatório vazio continua inválido e aponta o campo", () => {
    const res = AgentLeadEventSchema.safeParse({ ...base, telefone: "", status_funil: " " });
    expect(res.success).toBe(false);
    expect(res.error?.issues.map((i) => i.path.join("."))).toEqual(["telefone", "status_funil"]);
  });

  it("valores preenchidos e campos ausentes passam como vieram", () => {
    const parsed = AgentLeadEventSchema.parse({
      ...base,
      nome: " Joana ",
      temperatura: "quente",
      em_handoff: false,
    });
    expect(parsed).toMatchObject({ nome: "Joana", temperatura: "quente", em_handoff: false });
    expect("procedimento" in parsed).toBe(false);
  });

  it("o JSON Schema da documentação continua com os mesmos obrigatórios", () => {
    const json = z.toJSONSchema(AgentLeadEventSchema) as { required?: string[] };
    expect(json.required?.sort()).toEqual(
      ["atualizado_em", "event_id", "status_funil", "telefone"].sort(),
    );
  });
  it("campos: objeto e lista viram texto JSON; texto longo é cortado em 2.000", () => {
    const ev = AgentLeadEventSchema.parse({
      ...base,
      campos: { a: { x: 1 }, b: [1, 2], c: "ok", d: 3, e: true, f: null, g: "x".repeat(2500) },
    });
    expect(ev.campos).toEqual({
      a: '{"x":1}',
      b: "[1,2]",
      c: "ok",
      d: 3,
      e: true,
      f: null,
      g: "x".repeat(2000),
    });
  });
});
