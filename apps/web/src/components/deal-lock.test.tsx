import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../features/auth/types.ts";
import type { ContactDetail } from "../features/contacts/types.ts";
import type { Deal } from "../features/deals/types.ts";
import { json, renderInRouter, stubApi } from "../test/render.tsx";
import { DealCard } from "./deal-panel.tsx";

afterEach(() => vi.unstubAllGlobals());

const VENDEDOR = {
  user: { id: "u1", name: "Rafael", email: "r@x.com", role: "user", twoFactorEnabled: false },
  organization: null,
  membership: { role: "usuario" },
} satisfies Me;

const PIPELINE = {
  id: "p1",
  name: "Vendas",
  isDefault: true,
  autoCreateDeals: false,
  archivedAt: null,
  readOnly: false,
  usedByAgent: false,
  dealCount: 1,
  stages: [
    {
      id: "s1",
      name: "Novo",
      key: "novo",
      color: "#2F6FB0",
      order: 0,
      kind: "open",
      isInitial: true,
    },
    {
      id: "s2",
      name: "Ganho",
      key: "ganho",
      color: "#1F8A5B",
      order: 1,
      kind: "won",
      isInitial: false,
    },
  ],
};

const deal = (assignedTo: Deal["assignedTo"]): Deal => ({
  id: "d1",
  pipelineId: "p1",
  stageId: "s1",
  title: "Carla",
  value: null,
  contact: { id: "c1", name: "Carla", phone: "+5551999990000", origin: null },
  conversationId: null,
  assignedTo,
  tags: [],
  fields: {},
  origin: "manual",
  aiHandling: false,
  handoff: null,
  enteredStageAt: "2026-12-01T12:00:00.000Z",
  lastInteractionAt: null,
  nextAppointment: null,
  unread: 0,
  createdAt: "2026-12-01T12:00:00.000Z",
});

const CONTACT = { id: "c1", deal: null, ai: null, fields: {} } as unknown as ContactDetail;

function stub(d: Deal) {
  return stubApi(({ method, path, body }) => {
    if (path === "/api/me") return json(VENDEDOR);
    if (path === "/api/org/deals/d1")
      return json(method === "PATCH" ? { ...d, ...(body as object) } : d);
    if (path === "/api/org/pipelines") return json([PIPELINE]);
    return json([]);
  });
}

const HINT = "Só o responsável, o gestor ou o dono editam este card.";

describe("card que o vendedor não pode editar", { timeout: 20_000 }, () => {
  it("card de outra pessoa: campos desabilitados e a dica", async () => {
    stub(deal({ id: "u2", name: "Bruna" }));
    renderInRouter(<DealCard dealId="d1" contact={CONTACT} />);
    expect(await screen.findByText(HINT)).toBeInTheDocument();
    expect(screen.getByLabelText("Etapa")).toBeDisabled();
    expect(screen.getByLabelText("Responsável")).toBeDisabled();
    expect(screen.getByLabelText("Valor (R$)")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Ficar como responsável" })).toBeNull();
  });

  it("card sem responsável: o vendedor pode ficar como responsável", async () => {
    const calls = stub(deal(null));
    renderInRouter(<DealCard dealId="d1" contact={CONTACT} />);
    await userEvent.click(await screen.findByRole("button", { name: "Ficar como responsável" }));
    expect(calls.filter((c) => c.method === "PATCH")).toEqual([
      { method: "PATCH", path: "/api/org/deals/d1", body: { assignedTo: "u1" } },
    ]);
  });

  it("card do próprio vendedor: tudo editável, sem dica", async () => {
    stub(deal({ id: "u1", name: "Rafael" }));
    renderInRouter(<DealCard dealId="d1" contact={CONTACT} />);
    expect(await screen.findByLabelText("Etapa")).toBeEnabled();
    expect(screen.getByLabelText("Valor (R$)")).toBeEnabled();
    expect(screen.queryByText(HINT)).toBeNull();
  });
});
