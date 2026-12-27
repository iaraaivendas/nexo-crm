import { describe, expect, it } from "vitest";
import { ApiError } from "../lib/api.ts";
import { errorMessage, formErrors } from "./states.tsx";

const validation = (issues: { path: string[]; message: string }[]) =>
  new ApiError(422, { error: "validation", issues });

describe("errorMessage", () => {
  it("422 mostra a mensagem do primeiro problema de validação", () => {
    const err = validation([
      { path: ["name"], message: "Informe o nome" },
      { path: ["email"], message: "E-mail inválido" },
    ]);
    expect(errorMessage(err)).toBe("Informe o nome");
  });

  it("códigos conhecidos têm frase própria", () => {
    expect(errorMessage(new ApiError(409, { error: "instance_taken" }))).toBe(
      "Essa instância já está ligada a outra organização.",
    );
    expect(errorMessage(new ApiError(409, { error: "google_not_configured" }))).toBe(
      "A integração com o Google ainda não foi ativada no Nexo. Fale com o suporte.",
    );
  });

  it("erros da conexão pela Orkesio têm frase própria, mesmo com status 5xx", () => {
    expect(errorMessage(new ApiError(503, { error: "uazapi_not_configured" }))).toBe(
      "A Orkesio ainda não está configurada no servidor.",
    );
    expect(errorMessage(new ApiError(422, { error: "uazapi_invalid_instance" }))).toBe(
      "Token da instância inválido.",
    );
    expect(errorMessage(new ApiError(502, { error: "uazapi_webhook_failed" }))).toBe(
      "Não foi possível configurar o aviso da Orkesio. Tente de novo.",
    );
  });
});

describe("formErrors", () => {
  it("guarda os campos que o formulário mostra e manda o resto para o erro geral", () => {
    const err = validation([
      { path: ["subject"], message: "Informe o assunto" },
      { path: ["dealId"], message: "Card não encontrado" },
    ]);
    expect(formErrors(err, ["subject", "startsAt"])).toEqual({
      subject: "Informe o assunto",
      form: "Card não encontrado",
    });
  });

  it("sem problemas de validação, o erro geral é a mensagem padrão", () => {
    expect(formErrors(new ApiError(500, null), ["subject"])).toEqual({
      form: "O servidor teve um problema. Tente de novo em instantes.",
    });
  });
});
