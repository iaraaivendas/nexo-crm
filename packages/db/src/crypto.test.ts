import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createCipher } from "./crypto.ts";

const key = randomBytes(32).toString("base64");

describe("cifra AES-256-GCM", () => {
  it("ida e volta", () => {
    const c = createCipher(key);
    const secret = "apikey-da-instancia-123";
    const enc = c.encrypt(secret);
    expect(enc).not.toContain(secret);
    expect(enc.startsWith("v1:")).toBe(true);
    expect(c.decrypt(enc)).toBe(secret);
  });

  it("IV novo a cada cifragem", () => {
    const c = createCipher(key);
    expect(c.encrypt("x")).not.toBe(c.encrypt("x"));
  });

  it("chave errada não decifra", () => {
    const enc = createCipher(key).encrypt("x");
    expect(() => createCipher(randomBytes(32).toString("base64")).decrypt(enc)).toThrow();
  });

  it("recusa chave que não tem 32 bytes", () => {
    expect(() => createCipher("curta")).toThrow(/32 bytes/);
  });
});
