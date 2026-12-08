import { describe, expect, it } from "vitest";
import { z } from "zod";
import "../src/app.ts";

describe("mensagens de validação", () => {
  it("a API valida em português (a tela mostra a primeira mensagem)", () => {
    const email = z.email().safeParse("não-é-email");
    expect(email.error?.issues[0]?.message).toBe("Formato do endereço de e-mail inválido");
    const missing = z.object({ telefone: z.string() }).safeParse({});
    expect(missing.error?.issues[0]?.message).toMatch(/^Entrada inválida/);
  });
});
