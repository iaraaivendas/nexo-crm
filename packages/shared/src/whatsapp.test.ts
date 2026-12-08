import { describe, expect, it } from "vitest";
import { isInstanceName } from "./whatsapp.ts";

describe("isInstanceName", () => {
  it("aceita letras, números, _ e - de 2 a 64", () => {
    for (const ok of ["be-essence", "BeEssence_01", "ab", "a".repeat(64)]) {
      expect(isInstanceName(ok)).toBe(true);
    }
  });
  it("recusa espaço, acento, ponto e tamanhos fora da faixa", () => {
    for (const bad of ["a", "be essence", "clínica", "be.essence", "a".repeat(65), ""]) {
      expect(isInstanceName(bad)).toBe(false);
    }
  });
});
