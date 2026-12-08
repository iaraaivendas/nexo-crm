import { describe, expect, it } from "vitest";
import { fieldPatch } from "./fields.ts";

describe("fieldPatch", () => {
  it("manda só a chave alterada", () => {
    expect(fieldPatch("unidade", "Centro")).toEqual({ fields: { unidade: "Centro" } });
  });
  it("valor vazio vira null para limpar o campo", () => {
    expect(fieldPatch("temperatura", "")).toEqual({ fields: { temperatura: null } });
  });
});
