import { describe, expect, it } from "vitest";
import { acceptInviteError } from "./errors.ts";

describe("acceptInviteError", () => {
  it("conta existente, nos dois códigos do Better Auth", () => {
    for (const code of ["USER_ALREADY_EXISTS", "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"]) {
      expect(acceptInviteError(code, true)).toBe(
        "Já existe uma conta com este e-mail. Use “Já tenho conta”.",
      );
    }
  });
  it("senha errada, erro genérico e sem erro", () => {
    expect(acceptInviteError("INVALID_EMAIL_OR_PASSWORD", true)).toBe("Senha incorreta.");
    expect(acceptInviteError(null, true)).toBe(
      "Não foi possível aceitar o convite. Tente de novo.",
    );
    expect(acceptInviteError(null, false)).toBe("");
  });
});
