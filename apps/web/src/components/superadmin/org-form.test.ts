import { describe, expect, it } from "vitest";
import { draftFromOverrides, orgSlug, overridesFromDraft, planSummary } from "./org-form.ts";

describe("formulários do superadmin", () => {
  it("gera o endereço da organização a partir do nome", () => {
    expect(orgSlug("Clínica Aurora")).toBe("clinica-aurora");
    expect(orgSlug("  Studio & Bela Forma! ")).toBe("studio-bela-forma");
  });

  it("resume o plano sem preço", () => {
    expect(planSummary("essencial")).toBe(
      "2 pessoas · 1 número · 2 pipelines · sem API de agentes",
    );
    expect(planSummary("premium")).toContain("pipelines ilimitados");
    expect(planSummary("premium")).not.toContain("R$");
  });

  it("vai e volta entre ajustes e formulário", () => {
    const draft = draftFromOverrides({ users: 4, pipelines: null, agentApi: true });
    expect(draft.users).toBe("4");
    expect(draft.pipelines).toBe("sem-limite");
    expect(draft.whatsappConnections).toBe("");
    expect(overridesFromDraft(draft)).toEqual({
      value: { users: 4, pipelines: null, agentApi: true },
      error: null,
    });
  });

  it("recusa limite que não é inteiro positivo", () => {
    const draft = draftFromOverrides({});
    draft.users = "0";
    expect(overridesFromDraft(draft).error).toBe("Pessoas: use um número inteiro a partir de 1.");
  });
});
