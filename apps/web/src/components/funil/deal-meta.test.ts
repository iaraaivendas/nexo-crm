import { describe, expect, it } from "vitest";
import type { Deal } from "../../features/deals/types.ts";
import type { Pipeline } from "../../features/pipelines/types.ts";
import { addDays, todayKey } from "../../lib/dates.ts";
import { formatAgoShort } from "../../lib/format.ts";
import { dealBadge, dealSubtitle, periodLabel, splitStages, sumValues } from "./deal-meta.ts";

const deal = (over: Partial<Deal> = {}): Deal => ({
  id: "d1",
  pipelineId: "p1",
  stageId: "s1",
  title: "Mariana Souza",
  value: null,
  contact: { id: "c1", name: "Mariana Souza", phone: "+5551900000001", origin: "Instagram" },
  conversationId: "cv1",
  assignedTo: null,
  tags: [],
  fields: {},
  origin: "manual",
  aiHandling: false,
  handoff: null,
  enteredStageAt: "2026-12-07T12:00:00.000Z",
  lastInteractionAt: null,
  nextAppointment: null,
  unread: 0,
  createdAt: "2026-12-01T12:00:00.000Z",
  ...over,
});

describe("dealBadge", () => {
  it("handoff vence Ana atendendo", () => {
    const b = dealBadge(
      deal({
        aiHandling: true,
        handoff: { active: true, to: "Rafael", reason: null, since: null },
      }),
    );
    expect(b?.text).toBe("Handoff → Rafael");
  });
  it("Ana atendendo, depois não lidas, depois origem Ana", () => {
    expect(dealBadge(deal({ aiHandling: true }))?.text).toBe("Ana atendendo");
    expect(dealBadge(deal({ unread: 2 }))?.text).toBe("2 não lidas");
    expect(dealBadge(deal({ origin: "agent" }))?.text).toBe("Ana");
    expect(dealBadge(deal())).toBeNull();
  });
});

describe("dealSubtitle", () => {
  it("usa procedimento e unidade da IA", () => {
    expect(dealSubtitle(deal({ fields: { procedimento: "Botox", unidade: "Centro" } }))).toEqual({
      main: "Botox",
      muted: "Centro",
    });
  });
  it("cai no título quando difere do nome e some quando é igual", () => {
    expect(dealSubtitle(deal({ title: "Pacote de peeling" }))?.main).toBe("Pacote de peeling");
    expect(dealSubtitle(deal())).toBeNull();
  });
});

describe("colunas e somas", () => {
  it("etapas de perda vão para a coluna lateral, na ordem", () => {
    const p = {
      stages: [
        { id: "b", order: 1, kind: "won" },
        { id: "c", order: 2, kind: "lost" },
        { id: "a", order: 0, kind: "open" },
      ],
    } as Pipeline;
    const { main, side } = splitStages(p);
    expect(main.map((s) => s.id)).toEqual(["a", "b"]);
    expect(side.map((s) => s.id)).toEqual(["c"]);
  });
  it("soma ignora cards sem valor e devolve null quando nenhum tem", () => {
    expect(sumValues([deal({ value: 1500 }), deal({ value: null }), deal({ value: 250 })])).toBe(
      1750,
    );
    expect(sumValues([deal()])).toBeNull();
  });
});

describe("periodLabel e formatAgoShort", () => {
  it("reconhece os atalhos e mostra o intervalo nos outros casos", () => {
    const hoje = todayKey();
    expect(periodLabel(addDays(hoje, -29), hoje)).toBe("30 dias");
    expect(periodLabel("2026-11-01", "2026-11-30")).toBe("1 nov a 30 nov");
    expect(periodLabel(undefined, undefined)).toBeNull();
  });
  it("tempo curto para o rodapé do card", () => {
    const now = Date.parse("2026-12-07T15:00:00.000Z");
    expect(formatAgoShort("2026-12-07T14:59:50.000Z", now)).toBe("agora");
    expect(formatAgoShort("2026-12-07T14:48:00.000Z", now)).toBe("há 12 min");
    expect(formatAgoShort("2026-12-07T09:12:00.000Z", now)).toBe("há 5 h");
    expect(formatAgoShort("2026-12-04T15:00:00.000Z", now)).toBe("há 3 d");
  });
});
