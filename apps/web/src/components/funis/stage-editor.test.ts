import { describe, expect, it } from "vitest";
import { agentPhrase, slugKey } from "./stage-editor.tsx";

describe("editor de etapas", () => {
  it("gera a chave técnica a partir do nome", () => {
    expect(slugKey("Pré-reservado")).toBe("pre_reservado");
    expect(slugKey("  Não compareceu! ")).toBe("nao_compareceu");
    expect(slugKey("Pós atendimento 2")).toBe("pos_atendimento_2");
  });

  it("diz quem usa a etapa", () => {
    expect(agentPhrase("Ana")).toBe("pela Ana");
    expect(agentPhrase(null)).toBe("pela Ana");
    expect(agentPhrase("Sofia")).toBe("pelo agente Sofia");
  });
});
