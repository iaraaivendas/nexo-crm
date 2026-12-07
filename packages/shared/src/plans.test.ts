import { describe, expect, it } from "vitest";
import { PIPELINES_HARD_CAP, PLAN_LABELS, requiredPlanFor, resolveLimits } from "./plans.ts";

describe("resolveLimits", () => {
  it("Essencial tem 2 pipelines", () => {
    expect(resolveLimits("essencial").pipelines).toBe(2);
  });
  it("Premium tem pipelines ilimitados", () => {
    expect(resolveLimits("premium").pipelines).toBeNull();
  });
  it("aplica override do superadmin", () => {
    expect(resolveLimits("essencial", { pipelines: 4 }).pipelines).toBe(4);
  });
  it("valores da SPEC", () => {
    expect(resolveLimits("essencial")).toEqual({
      pipelines: 2,
      stagesPerPipeline: 12,
      users: 2,
      whatsappConnections: 1,
      agentApi: false,
      iaModule: false,
    });
    expect(resolveLimits("profissional")).toEqual({
      pipelines: 5,
      stagesPerPipeline: 20,
      users: 5,
      whatsappConnections: 3,
      agentApi: true,
      iaModule: false,
    });
    expect(resolveLimits("premium")).toEqual({
      pipelines: null,
      stagesPerPipeline: 30,
      users: 10,
      whatsappConnections: 5,
      agentApi: true,
      iaModule: true,
    });
    expect(PIPELINES_HARD_CAP).toBe(30);
    expect(PLAN_LABELS).toEqual({
      essencial: "Essencial",
      profissional: "Profissional",
      premium: "Premium",
    });
  });
});

describe("requiredPlanFor", () => {
  it("API de agentes a partir do Profissional", () => {
    expect(requiredPlanFor("agentApi", true)).toBe("profissional");
  });
  it("3 pipelines pede Profissional", () => {
    expect(requiredPlanFor("pipelines", 3)).toBe("profissional");
  });
  it("6 pipelines pede Premium", () => {
    expect(requiredPlanFor("pipelines", 6)).toBe("premium");
  });
  it("acima do teto técnico nenhum plano atende", () => {
    expect(requiredPlanFor("pipelines", 40)).toBeNull();
  });
  it("módulo IA só no Premium", () => {
    expect(requiredPlanFor("iaModule", true)).toBe("premium");
  });
  it("3 usuários pede Profissional", () => {
    expect(requiredPlanFor("users", 3)).toBe("profissional");
  });
});
