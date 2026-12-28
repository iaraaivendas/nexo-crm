import { describe, expect, it } from "vitest";
import { validateFunilSearch } from "./search.ts";

describe("validateFunilSearch", () => {
  it("guarda a visão em lista e o card aberto (layout Pipefy)", () => {
    expect(validateFunilSearch({ view: "lista", card: "d1" })).toMatchObject({
      view: "lista",
      card: "d1",
    });
  });

  it("visão desconhecida volta para o kanban (sem parâmetro)", () => {
    expect(validateFunilSearch({ view: "grade" }).view).toBeUndefined();
  });
});
