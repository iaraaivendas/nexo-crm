import { describe, expect, it } from "vitest";
import type { TimelineEvent } from "../../features/contacts/types.ts";
import type { Deal as RealDeal } from "../../features/deals/types.ts";
import type { Member as RealMember } from "../../features/members/types.ts";
import type { Pipeline as RealPipeline } from "../../features/pipelines/types.ts";
import {
  phoneToE164,
  toDealPatch,
  toPipefyDeal,
  toPipefyHistory,
  toPipefyMembers,
  toPipefyPipeline,
  undoPatch,
} from "./adapter.ts";

const stage = (
  id: string,
  name: string,
  order: number,
  extra: Partial<RealPipeline["stages"][0]> = {},
) => ({
  id,
  name,
  key: id,
  color: "#123456",
  order,
  kind: "open" as const,
  isInitial: false,
  usedByAgent: false,
  ...extra,
});

const pipeline: RealPipeline = {
  id: "p1",
  name: "Atendimento Ana",
  isDefault: true,
  autoCreateDeals: true,
  archivedAt: null,
  readOnly: false,
  usedByAgent: true,
  dealCount: 2,
  stages: [stage("s2", "Informado", 2), stage("s1", "Novo", 1, { isInitial: true })],
};

const deal: RealDeal = {
  id: "d1",
  pipelineId: "p1",
  stageId: "s1",
  title: "Bianca Moura",
  value: 1200,
  contact: { id: "c1", name: "Bianca Moura", phone: "+5551999990105", origin: "Instagram" },
  conversationId: "cv1",
  assignedTo: { id: "u1", name: "Bruna Teixeira" },
  tags: ["VIP"],
  fields: {
    procedimento: "Preenchimento labial",
    temperatura: "morno",
    observacoes: "ligar à tarde",
    vencimento: "2026-12-10T21:00:00.000Z",
  },
  origin: "agent",
  aiHandling: true,
  handoff: { active: true, to: "Equipe", reason: "pediu humano" } as RealDeal["handoff"],
  enteredStageAt: "2026-12-09T10:00:00.000Z",
  lastInteractionAt: null,
  nextAppointment: null,
  unread: 0,
  createdAt: "2026-12-08T10:00:00.000Z",
};

describe("adaptador do layout Pipefy", () => {
  it("funil: etapas na ordem e nome do agente quando a IA move os cards", () => {
    const p = toPipefyPipeline(pipeline, "Ana");
    expect(p.stages.map((s) => s.name)).toEqual(["Novo", "Informado"]);
    expect(p.agentName).toBe("Ana");
    expect(toPipefyPipeline({ ...pipeline, usedByAgent: false }, "Ana").agentName).toBeNull();
  });

  it("card: contato, telefone formatado, responsável por id, handoff e temperatura", () => {
    const d = toPipefyDeal(deal);
    expect(d).toMatchObject({
      contactName: "Bianca Moura",
      phone: "+55 51 99999-0105",
      assignedTo: "u1",
      handoff: { ativo: true, destino: "Equipe", motivo: "pediu humano" },
      fields: {
        procedimento: "Preenchimento labial",
        temperatura: "morna",
        observacoes: "ligar à tarde",
      },
      lastInteractionAt: "2026-12-09T10:00:00.000Z",
      dueAt: "2026-12-10T21:00:00.000Z",
      history: [],
    });
  });

  it("membros: só os ativos, identificados pelo usuário", () => {
    const members = [
      { id: "m1", userId: "u1", name: "Bruna", active: true },
      { id: "m2", userId: "u2", name: "Caio", active: false },
    ] as RealMember[];
    expect(toPipefyMembers(members)).toEqual([{ id: "u1", name: "Bruna" }]);
  });

  it("histórico: mudança de etapa aponta a etapa pelo nome; Ana vira agente", () => {
    const events = [
      {
        id: "e1",
        occurredAt: "2026-12-09T11:00:00.000Z",
        author: { type: "agent", id: "a1", name: "Ana" },
        type: "etapa",
        data: {
          pipelineName: "Atendimento Ana",
          from: null,
          to: { name: "Informado", color: "#1" },
          fromPipelineName: null,
          note: null,
        },
      },
      {
        id: "e2",
        occurredAt: "2026-12-09T09:00:00.000Z",
        author: { type: "user", id: "u1", name: "Bruna" },
        type: "sistema",
        data: { text: "Card criado" },
      },
    ] as TimelineEvent[];
    const h = toPipefyHistory(events, toPipefyPipeline(pipeline, "Ana"));
    expect(h[0]).toMatchObject({
      id: "e1",
      author: "agent:ana",
      stageId: "s2",
      text: "Card movido de fase",
    });
    expect(h[1]).toMatchObject({ id: "e2", author: "user:u1", text: "Card criado" });
  });

  it("edição do card volta no formato da API (temperatura e campos)", () => {
    expect(
      toDealPatch({
        value: 300,
        assignedTo: null,
        fields: { temperatura: "fria", unidade: "Centro" },
      }),
    ).toEqual({ value: 300, assignedTo: null, fields: { temperatura: "frio", unidade: "Centro" } });
    // vencimento mora nos campos livres do card (a API mescla os campos)
    expect(toDealPatch({ dueAt: "2026-12-10T21:00:00.000Z" })).toEqual({
      fields: { vencimento: "2026-12-10T21:00:00.000Z" },
    });
    expect(toDealPatch({ dueAt: null, fields: { unidade: "Centro" } })).toEqual({
      fields: { unidade: "Centro", vencimento: null },
    });
  });

  it("apagar um campo no card vai como null (a API mescla e o vazio precisa chegar)", () => {
    expect(toDealPatch({ fields: { procedimento: undefined, temperatura: undefined } })).toEqual({
      fields: { procedimento: null, temperatura: null },
    });
  });

  it("desfazer devolve os valores de antes só das chaves editadas", () => {
    const d = toPipefyDeal(deal);
    expect(
      undoPatch(d, {
        title: "Outro",
        value: 9,
        assignedTo: null,
        tags: [],
        dueAt: null,
        fields: { procedimento: "Botox", unidade: "Centro" },
      }),
    ).toStrictEqual({
      title: "Bianca Moura",
      value: 1200,
      assignedTo: "u1",
      tags: ["VIP"],
      dueAt: "2026-12-10T21:00:00.000Z",
      fields: { procedimento: "Preenchimento labial", unidade: undefined },
    });
    expect(undoPatch(d, { fields: { temperatura: "quente" } })).toEqual({
      fields: { temperatura: "morna" },
    });
  });

  it("telefone travado quando o card já tem conversa no WhatsApp", () => {
    expect(toPipefyDeal(deal).phoneLocked).toBe(true);
    expect(toPipefyDeal({ ...deal, conversationId: null }).phoneLocked).toBe(false);
  });

  it("pedido de pré-reserva da Ana só aparece enquanto não há agendamento", () => {
    const pedido = { ...deal, fields: { ...deal.fields, pre_reserva: "sex, manhã" } };
    expect(toPipefyDeal(pedido)).toMatchObject({ contactId: "c1", preReserva: "sex, manhã" });
    const agendado = {
      ...pedido,
      nextAppointment: { startsAt: "2026-12-12T13:00:00.000Z" },
    } as RealDeal;
    expect(toPipefyDeal(agendado).preReserva).toBeNull();
    expect(toPipefyDeal(deal).preReserva).toBeNull();
  });

  it("telefone do formulário vira E.164", () => {
    expect(phoneToE164("+55 51 99999-0105")).toBe("+5551999990105");
  });
});
