import { describe, expect, it } from "vitest";
import { canClaimDeal, canEditDeal, viewerOf } from "./permissions.ts";

const me = (role: "admin" | "usuario", platform: "user" | "superadmin" = "user") =>
  viewerOf({
    user: { id: "u1", name: "Rafael", email: "r@x.com", role: platform, twoFactorEnabled: true },
    organization: null,
    membership: { role },
  });

describe("quem edita o card", () => {
  it("dono e gestor (admin) e superadmin editam qualquer card", () => {
    expect(canEditDeal(me("admin"), "outra")).toBe(true);
    expect(canEditDeal(me("admin"), null)).toBe(true);
    expect(canEditDeal(me("usuario", "superadmin"), "outra")).toBe(true);
  });

  it("vendedor edita só o card em que é o responsável", () => {
    expect(canEditDeal(me("usuario"), "u1")).toBe(true);
    expect(canEditDeal(me("usuario"), "outra")).toBe(false);
    expect(canEditDeal(me("usuario"), null)).toBe(false);
  });

  it("vendedor pode se atribuir ao card sem responsável", () => {
    expect(canClaimDeal(me("usuario"), null)).toBe(true);
    expect(canClaimDeal(me("usuario"), "outra")).toBe(false);
    expect(canClaimDeal(me("admin"), null)).toBe(false);
  });

  it("sem sessão carregada, a tela não trava (o servidor decide)", () => {
    expect(canEditDeal(viewerOf(undefined), "outra")).toBe(true);
    expect(canClaimDeal(viewerOf(undefined), null)).toBe(false);
  });
});
