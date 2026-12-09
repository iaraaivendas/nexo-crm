import type { Deal, Member, Pipeline } from "./types.ts";

// Dados fictícios até a API de pipelines e cards (PLANO, Task 19). Nomes e telefones inventados.

export const CURRENT_USER_ID = "u_lucas";

export const MEMBERS: Member[] = [
  { id: "u_lucas", name: "Lucas Prado" },
  { id: "u_alessandra", name: "Dra. Alessandra" },
  { id: "u_camila", name: "Camila Rocha" },
];

export const UNIDADES = ["Canoas", "Capão da Canoa"];

export const PIPELINES: Pipeline[] = [
  {
    id: "p_ana",
    name: "Atendimento Ana",
    isDefault: true,
    agentName: "Ana",
    stages: [
      { id: "s_novo", key: "novo", name: "Novo", color: "#2F6FB0", kind: "open", isInitial: true },
      {
        id: "s_inf",
        key: "informado",
        name: "Informado",
        color: "#7A4FB5",
        kind: "open",
        isInitial: false,
      },
      {
        id: "s_qual",
        key: "qualificado",
        name: "Qualificado",
        color: "#0E6E63",
        kind: "open",
        isInitial: false,
      },
      {
        id: "s_pre",
        key: "pre_reservado",
        name: "Pré-reservado",
        color: "#C26A0E",
        kind: "open",
        isInitial: false,
      },
      {
        id: "s_conf",
        key: "confirmado",
        name: "Confirmado",
        color: "#2E8B57",
        kind: "won",
        isInitial: false,
      },
      {
        id: "s_pos",
        key: "pos_atendimento",
        name: "Pós-atendimento",
        color: "#4A6B8A",
        kind: "open",
        isInitial: false,
      },
      {
        id: "s_ns",
        key: "no_show",
        name: "Não compareceu",
        color: "#B4443A",
        kind: "lost",
        isInitial: false,
      },
      {
        id: "s_ina",
        key: "inativo",
        name: "Inativo",
        color: "#7B7F80",
        kind: "lost",
        isInitial: false,
      },
    ],
  },
  {
    id: "p_pos",
    name: "Pós-venda e retorno",
    isDefault: false,
    agentName: null,
    stages: [
      {
        id: "s_r1",
        key: "agendar_retorno",
        name: "Agendar retorno",
        color: "#2F6FB0",
        kind: "open",
        isInitial: true,
      },
      {
        id: "s_r2",
        key: "retorno_marcado",
        name: "Retorno marcado",
        color: "#C26A0E",
        kind: "open",
        isInitial: false,
      },
      {
        id: "s_r3",
        key: "fidelizado",
        name: "Fidelizado",
        color: "#2E8B57",
        kind: "won",
        isInitial: false,
      },
    ],
  },
];

const now = Date.now();
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const ahead = (min: number) => new Date(now + min * 60_000).toISOString();

interface Seed {
  name: string;
  phone: string;
  stage: string;
  value: number | null;
  assigned: string | null;
  procedimento?: string;
  unidade?: string;
  temperatura?: "fria" | "morna" | "quente";
  tags?: string[];
  ai?: boolean;
  handoff?: { destino: string; motivo: string };
  lastMin: number;
  stageMin: number;
  due?: number;
  pipeline?: string;
}

const SEEDS: Seed[] = [
  {
    name: "Juliana Ferraz",
    phone: "+55 51 99999-0101",
    stage: "s_novo",
    value: null,
    assigned: null,
    ai: true,
    lastMin: 4,
    stageMin: 4,
    tags: ["Instagram"],
  },
  {
    name: "Marcos Vieira",
    phone: "+55 51 99999-0102",
    stage: "s_novo",
    value: null,
    assigned: null,
    ai: true,
    lastMin: 18,
    stageMin: 18,
  },
  {
    name: "Patrícia Lemos",
    phone: "+55 51 99999-0103",
    stage: "s_novo",
    value: null,
    assigned: null,
    ai: true,
    lastMin: 95,
    stageMin: 95,
    tags: ["Google"],
  },
  {
    name: "Renata Duarte",
    phone: "+55 51 99999-0104",
    stage: "s_inf",
    value: 450,
    assigned: null,
    procedimento: "Limpeza de pele",
    unidade: "Canoas",
    temperatura: "morna",
    ai: true,
    lastMin: 32,
    stageMin: 60,
  },
  {
    name: "Bianca Moura",
    phone: "+55 51 99999-0105",
    stage: "s_inf",
    value: 1200,
    assigned: null,
    procedimento: "Preenchimento labial",
    unidade: "Capão da Canoa",
    temperatura: "quente",
    ai: true,
    lastMin: 140,
    stageMin: 300,
    tags: ["Instagram"],
  },
  {
    name: "Fernanda Kist",
    phone: "+55 51 99999-0106",
    stage: "s_qual",
    value: 1800,
    assigned: "u_lucas",
    procedimento: "Harmonização facial",
    unidade: "Canoas",
    temperatura: "quente",
    handoff: { destino: "Lucas", motivo: "Quer condição para pacote" },
    lastMin: 22,
    stageMin: 120,
    tags: ["Retorno"],
  },
  {
    name: "Aline Becker",
    phone: "+55 51 99999-0107",
    stage: "s_qual",
    value: 900,
    assigned: "u_camila",
    procedimento: "Depilação a laser",
    unidade: "Canoas",
    temperatura: "morna",
    lastMin: 600,
    stageMin: 1500,
    due: -120,
  },
  {
    name: "Carla Nunes",
    phone: "+55 51 99999-0108",
    stage: "s_pre",
    value: 1500,
    assigned: "u_alessandra",
    procedimento: "Toxina botulínica",
    unidade: "Capão da Canoa",
    temperatura: "quente",
    handoff: { destino: "Dra. Alessandra", motivo: "Pedido de agendamento: sexta à tarde" },
    lastMin: 50,
    stageMin: 200,
    due: 1440,
  },
  {
    name: "Gabriela Santos",
    phone: "+55 51 99999-0109",
    stage: "s_pre",
    value: 650,
    assigned: "u_lucas",
    procedimento: "Limpeza de pele",
    unidade: "Canoas",
    temperatura: "morna",
    lastMin: 1300,
    stageMin: 2900,
    due: -60,
  },
  {
    name: "Luana Pereira",
    phone: "+55 51 99999-0110",
    stage: "s_conf",
    value: 2200,
    assigned: "u_alessandra",
    procedimento: "Bioestimulador",
    unidade: "Canoas",
    temperatura: "quente",
    lastMin: 240,
    stageMin: 2000,
    tags: ["VIP"],
  },
  {
    name: "Simone Klein",
    phone: "+55 51 99999-0111",
    stage: "s_conf",
    value: 480,
    assigned: "u_camila",
    procedimento: "Peeling",
    unidade: "Capão da Canoa",
    lastMin: 3000,
    stageMin: 4300,
  },
  {
    name: "Daniela Rocha",
    phone: "+55 51 99999-0112",
    stage: "s_pos",
    value: 1200,
    assigned: "u_lucas",
    procedimento: "Preenchimento labial",
    unidade: "Canoas",
    lastMin: 5000,
    stageMin: 7000,
    tags: ["Retorno"],
  },
  {
    name: "Viviane Castro",
    phone: "+55 51 99999-0113",
    stage: "s_ns",
    value: 450,
    assigned: "u_camila",
    procedimento: "Limpeza de pele",
    unidade: "Canoas",
    lastMin: 8000,
    stageMin: 8000,
  },
  {
    name: "Tatiane Lopes",
    phone: "+55 51 99999-0114",
    stage: "s_ina",
    value: null,
    assigned: null,
    lastMin: 20000,
    stageMin: 20000,
    tags: ["Google"],
  },
  {
    name: "Roberta Lima",
    phone: "+55 51 99999-0115",
    stage: "s_r1",
    value: 300,
    assigned: "u_camila",
    procedimento: "Manutenção toxina",
    unidade: "Canoas",
    lastMin: 900,
    stageMin: 900,
    pipeline: "p_pos",
  },
  {
    name: "Elisa Martins",
    phone: "+55 51 99999-0116",
    stage: "s_r2",
    value: 300,
    assigned: "u_lucas",
    procedimento: "Retorno peeling",
    unidade: "Canoas",
    lastMin: 3000,
    stageMin: 3000,
    pipeline: "p_pos",
  },
];

export const INITIAL_DEALS: Deal[] = SEEDS.map((s, i) => {
  const id = `deal_${(1480860000 + i * 137).toString()}`;
  const created = ago(Math.max(s.stageMin, s.lastMin) + 60 * (i + 1));
  return {
    id,
    pipelineId: s.pipeline ?? "p_ana",
    stageId: s.stage,
    title: s.name,
    contactName: s.name,
    phone: s.phone,
    value: s.value,
    assignedTo: s.assigned,
    tags: s.tags ?? [],
    fields: { procedimento: s.procedimento, unidade: s.unidade, temperatura: s.temperatura },
    origin: s.ai ? "agent" : "auto",
    aiHandling: Boolean(s.ai),
    handoff: s.handoff ? { ativo: true, ...s.handoff } : null,
    dueAt: s.due === undefined ? null : s.due < 0 ? ago(-s.due) : ahead(s.due),
    enteredStageAt: ago(s.stageMin),
    lastInteractionAt: ago(s.lastMin),
    createdAt: created,
    history: [
      ...(s.handoff
        ? [
            {
              id: `${id}_h`,
              at: ago(s.lastMin),
              author: "agent:ana",
              text: `Handoff → ${s.handoff.destino}: ${s.handoff.motivo}`,
            },
          ]
        : []),
      {
        id: `${id}_m`,
        at: ago(s.stageMin),
        author: s.ai || s.handoff ? "agent:ana" : "user:u_lucas",
        text: "Card movido de fase",
        stageId: s.stage,
      },
      {
        id: `${id}_c`,
        at: created,
        author: "system",
        text: "Card criado a partir de uma nova conversa no WhatsApp",
      },
    ],
  };
});
