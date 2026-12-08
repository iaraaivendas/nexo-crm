import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BlurField } from "./deal-panel.tsx";

const onlyDigits = (v: string) => (/^\d*$/.test(v) ? null : "Use só números.");

describe("BlurField", () => {
  it("valor inválido mostra o erro no campo e não grava; corrigido, grava", async () => {
    const onSave = vi.fn();
    render(<BlurField label="Valor (R$)" value="10" onSave={onSave} validate={onlyDigits} />);
    const input = screen.getByLabelText("Valor (R$)");
    await userEvent.clear(input);
    await userEvent.type(input, "abc");
    await userEvent.tab();
    expect(screen.getByRole("alert")).toHaveTextContent("Use só números.");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(onSave).not.toHaveBeenCalled();

    await userEvent.clear(input);
    await userEvent.type(input, "1500{Enter}");
    expect(onSave).toHaveBeenCalledWith("1500");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("Esc volta ao valor salvo e tira o erro", async () => {
    render(<BlurField label="Valor (R$)" value="10" onSave={() => {}} validate={onlyDigits} />);
    const input = screen.getByLabelText("Valor (R$)");
    await userEvent.clear(input);
    await userEvent.type(input, "abc");
    await userEvent.tab();
    await userEvent.click(input);
    await userEvent.keyboard("{Escape}");
    expect(input).toHaveValue("10");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
