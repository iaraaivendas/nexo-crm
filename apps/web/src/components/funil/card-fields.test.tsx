import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Deal } from "../../features/deals/types.ts";
import { formatMoney } from "../../lib/format.ts";
import { CardFields } from "./card-fields.tsx";

const base: Deal = {
  id: "d1",
  pipelineId: "p1",
  stageId: "s1",
  title: "Bianca Moura",
  value: null,
  contact: { id: "c1", name: "Bianca Moura", phone: "+5551999990105", origin: "Instagram" },
  conversationId: null,
  assignedTo: null,
  tags: [],
  fields: {},
  origin: "manual",
  aiHandling: false,
  handoff: null,
  enteredStageAt: "2026-12-09T10:00:00.000Z",
  lastInteractionAt: null,
  nextAppointment: null,
  unread: 0,
  createdAt: "2026-12-09T10:00:00.000Z",
};

const field = (label: string) => screen.getByText(label).closest(".kfield") as HTMLElement;

describe("CardFields (campos do card no estilo Pipefy)", () => {
  it("mostra telefone formatado, origem e 'Sem responsável' com rótulo", () => {
    render(<CardFields deal={base} />);
    expect(within(field("Telefone")).getByText("+55 51 99999-0105")).toBeInTheDocument();
    expect(within(field("Origem")).getByText("Instagram")).toBeInTheDocument();
    expect(within(field("Responsável")).getByText("Sem responsável")).toBeInTheDocument();
    expect(screen.queryByText("Valor")).not.toBeInTheDocument();
    expect(screen.queryByText("Procedimento")).not.toBeInTheDocument();
  });

  it("com valor, procedimento, unidade e responsável, mostra cada um no seu campo", () => {
    render(
      <CardFields
        deal={{
          ...base,
          value: 1200,
          fields: { procedimento: "Preenchimento labial", unidade: "Centro" },
          assignedTo: { id: "u1", name: "Bruna Teixeira" },
        }}
      />,
    );
    expect(within(field("Valor")).getByText(formatMoney(1200))).toBeInTheDocument();
    const proc = field("Procedimento");
    expect(within(proc).getByText("Preenchimento labial")).toBeInTheDocument();
    expect(within(proc).getByText("Centro")).toBeInTheDocument();
    expect(within(field("Responsável")).getByText("Bruna Teixeira")).toBeInTheDocument();
  });
});
