import { describe, expect, it } from "vitest";
import { editedFields } from "./labels.ts";

describe("editedFields", () => {
  it("troca as chaves gravadas pela API por nomes em português", () => {
    expect(editedFields(["name", "email", "origin", "tags", "notes"])).toBe(
      "nome, e-mail, origem, tags e observações",
    );
    expect(editedFields(["fields.pre_reserva"])).toBe("pré-reserva");
    expect(editedFields(["fields.cor_favorita", "name"])).toBe("cor favorita e nome");
  });
});
