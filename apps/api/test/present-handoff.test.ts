import { describe, expect, it } from "vitest";
import { presentHandoff } from "../src/deals/present.ts";

describe("presentHandoff", () => {
  it("converte o horário do agente para ISO em UTC, como o resto da API", () => {
    expect(
      presentHandoff({
        ativo: true,
        tipo: "humano",
        motivo: "quer falar com a doutora",
        destino: "recepção",
        desde: "2026-12-07T10:00:00-03:00",
      }),
    ).toEqual({
      active: true,
      to: "recepção",
      reason: "quer falar com a doutora",
      since: "2026-12-07T13:00:00.000Z",
    });
  });

  it("horário ausente ou inválido vira null; handoff inativo vira null", () => {
    const base = { ativo: true, tipo: null, motivo: null, destino: null };
    expect(presentHandoff({ ...base, desde: null })?.since).toBeNull();
    expect(presentHandoff({ ...base, desde: "ontem" })?.since).toBeNull();
    expect(presentHandoff({ ...base, ativo: false, desde: null })).toBeNull();
  });
});
