import { describe, expect, it } from "vitest";
import { normalizePhone } from "./phone.ts";

describe("normalizePhone", () => {
  it.each([
    "5551996233390",
    "51996233390",
    "(51) 99623-3390",
    "5551996233390@s.whatsapp.net",
    "+55 51 99623-3390",
    "555196233390",
    "555196233390@s.whatsapp.net",
  ])("%s vira +5551996233390", (input) => {
    expect(normalizePhone(input)).toBe("+5551996233390");
  });

  it("fixo brasileiro mantém 8 dígitos", () => {
    expect(normalizePhone("(51) 3333-4444")).toBe("+555133334444");
  });

  it.each([
    "120363@g.us",
    "status@broadcast",
    "120363@newsletter",
    "123456789@lid",
    "",
    "abc",
    "123",
  ])("%s é ignorado", (input) => {
    expect(normalizePhone(input)).toBeNull();
  });

  it("número estrangeiro com +", () => {
    expect(normalizePhone("+1 415 555 2671")).toBe("+14155552671");
  });
});
