import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PlanLimitDialog } from "./plan-limit-dialog.tsx";

describe("PlanLimitDialog", () => {
  it("mostra o plano que libera e quem pode mudar, sem preço", async () => {
    render(
      <PlanLimitDialog
        open
        onOpenChange={() => {}}
        limit="pipelines"
        requiredPlan="profissional"
      />,
    );
    expect(await screen.findByText("Disponível no plano Profissional")).toBeInTheDocument();
    expect(
      screen.getByText("Peça ao responsável pela sua conta para mudar o plano."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/R\$/)).not.toBeInTheDocument();
  });
});
