import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json, renderInRouter, stubApi } from "../../test/render.tsx";
import { NewContactDialog } from "./new-contact-dialog.tsx";

afterEach(() => vi.unstubAllGlobals());

async function fillAndSave() {
  await userEvent.type(await screen.findByLabelText("Nome"), "Carla Menezes");
  await userEvent.type(screen.getByLabelText("Telefone"), "51 99999-0000");
  await userEvent.click(screen.getByRole("button", { name: "Salvar contato" }));
}

function stubCreate(response: () => Response) {
  return stubApi(({ method, path }) => {
    if (path === "/api/org/contacts/facets") return json({ origins: [], tags: [] });
    if (method === "POST" && path === "/api/org/contacts") return response();
    return json({ error: "not_found" }, 404);
  });
}

describe("NewContactDialog", { timeout: 20_000 }, () => {
  it("422 num campo que o diálogo não mostra aparece como erro geral", async () => {
    stubCreate(() =>
      json(
        { error: "validation", issues: [{ path: ["origin"], message: "Origem muito longa" }] },
        422,
      ),
    );
    renderInRouter(<NewContactDialog open onOpenChange={() => {}} />);
    await fillAndSave();
    expect(await screen.findByRole("alert")).toHaveTextContent("Origem muito longa");
  });

  it("422 num campo mostrado fica embaixo dele", async () => {
    stubCreate(() =>
      json({ error: "validation", issues: [{ path: ["email"], message: "E-mail inválido" }] }, 422),
    );
    renderInRouter(<NewContactDialog open onOpenChange={() => {}} />);
    await fillAndSave();
    expect(await screen.findByText("E-mail inválido")).toBeInTheDocument();
    expect(screen.getByLabelText("E-mail")).toHaveAttribute("aria-invalid", "true");
  });

  it("erro do servidor aparece dentro do diálogo", async () => {
    stubCreate(() => json({ error: "internal" }, 500));
    renderInRouter(<NewContactDialog open onOpenChange={() => {}} />);
    await fillAndSave();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "O servidor teve um problema. Tente de novo em instantes.",
    );
  });
});
