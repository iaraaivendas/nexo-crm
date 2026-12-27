/**
 * Dados fictícios do modo mock: uma clínica de estética inventada ("Clínica Aurora"),
 * com nomes inventados e telefones claramente fictícios (+55 51 90000-0xxx).
 * Tudo é relativo a `now`, então o painel e a caixa sempre parecem "de hoje".
 */
import type { Plan } from "@nexo/shared";
import type { Handoff, MessageAuthor } from "../features/conversations/types.ts";
import type { Temperature } from "../features/deals/types.ts";
import type {
  Db,
  DbAppointment,
  DbContact,
  DbConversation,
  DbDeal,
  DbMessage,
  DbPipeline,
  DbStage,
  DbTimeline,
} from "./db-types.ts";

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
/** America/Sao_Paulo não tem horário de verão desde 2019: UTC−3 fixo. */
export const TZ_OFFSET = 3 * HOUR;
export const MOCK_PASSWORD = "nexo1234";
/** Código do app autenticador aceito pelo mock. */
export const MOCK_TOTP_CODE = "123456";
/** Códigos reserva que o mock entrega ao ativar e aceita no login (cada um uma vez). */
export const MOCK_BACKUP_CODES = Array.from(
  { length: 10 },
  (_, i) => `NEXO${i}-${10007 + i * 7919}`,
);

export const ORG_ID = "org_aurora";
export const ME_ID = "u_rafael";
export const AGENT_ID = "agent_ana";
export const ANA_PIPELINE = "p_ana";

type Proc = { name: string; tag: string; value: number; duration: number };
type TimelineInput = Omit<DbTimeline, "orgId" | "contactId" | "dealId" | "id">;

export function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Meia-noite local (UTC−3) do dia de `ts`, como instante UTC. */
export function localMidnight(ts: number): number {
  const local = new Date(ts - TZ_OFFSET);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + TZ_OFFSET;
}

/** Dia da semana local (0 = domingo). */
export function localWeekday(ts: number): number {
  return new Date(ts - TZ_OFFSET).getUTCDay();
}

/** "HH:mm" local */
export function localHm(ts: number): string {
  const d = new Date(ts - TZ_OFFSET);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

const iso = (ts: number) => new Date(ts).toISOString();

export function phoneFor(n: number): string {
  return `+55519000${String(n).padStart(5, "0")}`;
}

/* ── Catálogo ─────────────────────────────────────────────────────────── */

export const PROCEDURES: Proc[] = [
  { name: "Limpeza de pele profunda", tag: "Limpeza de pele", value: 220, duration: 60 },
  { name: "Toxina botulínica", tag: "Toxina", value: 1200, duration: 45 },
  { name: "Preenchimento labial", tag: "Preenchimento", value: 1500, duration: 60 },
  { name: "Bioestimulador de colágeno", tag: "Bioestimulador", value: 2400, duration: 60 },
  { name: "Peeling químico", tag: "Peeling", value: 380, duration: 45 },
  { name: "Microagulhamento", tag: "Microagulhamento", value: 450, duration: 60 },
  { name: "Drenagem linfática (pacote)", tag: "Drenagem", value: 600, duration: 50 },
  { name: "Harmonização facial", tag: "Harmonização", value: 3800, duration: 90 },
];

const ANA_STAGES: Omit<DbStage, "id">[] = [
  { key: "novo", name: "Novo", color: "#2F6FB0", order: 0, kind: "open", isInitial: true },
  {
    key: "informado",
    name: "Informado",
    color: "#7A4FB5",
    order: 1,
    kind: "open",
    isInitial: false,
  },
  {
    key: "qualificado",
    name: "Qualificado",
    color: "#0E6E63",
    order: 2,
    kind: "open",
    isInitial: false,
  },
  {
    key: "pre_reservado",
    name: "Pré-reservado",
    color: "#C26A0E",
    order: 3,
    kind: "open",
    isInitial: false,
  },
  {
    key: "confirmado",
    name: "Confirmado",
    color: "#2E8B57",
    order: 4,
    kind: "open",
    isInitial: false,
  },
  {
    key: "pos_atendimento",
    name: "Pós-atendimento",
    color: "#4A6B8A",
    order: 5,
    kind: "won",
    isInitial: false,
  },
  {
    key: "no_show",
    name: "Não compareceu",
    color: "#B4443A",
    order: 6,
    kind: "lost",
    isInitial: false,
  },
  { key: "inativo", name: "Inativo", color: "#7B7F80", order: 7, kind: "lost", isInitial: false },
];

const POS_STAGES: Omit<DbStage, "id">[] = [
  {
    key: "retorno_agendado",
    name: "Retorno agendado",
    color: "#7A4FB5",
    order: 0,
    kind: "open",
    isInitial: true,
  },
  {
    key: "em_acompanhamento",
    name: "Em acompanhamento",
    color: "#C26A0E",
    order: 1,
    kind: "open",
    isInitial: false,
  },
  {
    key: "pacote_fechado",
    name: "Pacote fechado",
    color: "#2E8B57",
    order: 2,
    kind: "won",
    isInitial: false,
  },
  {
    key: "sem_retorno",
    name: "Sem retorno",
    color: "#7B7F80",
    order: 3,
    kind: "lost",
    isInitial: false,
  },
];

const FIRST = [
  "Amanda",
  "Beatriz",
  "Camila",
  "Daniela",
  "Eduarda",
  "Gabriela",
  "Isabela",
  "Jéssica",
  "Larissa",
  "Luana",
  "Manuela",
  "Natália",
  "Priscila",
  "Rafaela",
  "Sabrina",
  "Thaís",
  "Viviane",
  "Yasmin",
  "Aline",
  "Cíntia",
  "Débora",
  "Elaine",
  "Flávia",
  "Giovana",
  "Heloísa",
  "Ingrid",
  "Joana",
  "Kátia",
  "Lívia",
  "Melissa",
  "Nicole",
  "Olívia",
  "Paula",
  "Renata",
  "Simone",
  "Tânia",
  "Valéria",
  "André",
  "Bruno",
  "Diego",
  "Eduardo",
  "Felipe",
  "Henrique",
  "Marcelo",
  "Rodrigo",
  "Thiago",
];
const LAST = [
  "Almeida",
  "Barbosa",
  "Cardoso",
  "Castro",
  "Correia",
  "Costa",
  "Duarte",
  "Fagundes",
  "Ferraz",
  "Freitas",
  "Gomes",
  "Lacerda",
  "Machado",
  "Martins",
  "Medeiros",
  "Nogueira",
  "Pereira",
  "Quadros",
  "Rocha",
  "Sales",
  "Silveira",
  "Tavares",
  "Vieira",
  "Xavier",
  "Zanella",
  "Bittencourt",
  "Becker",
  "Schmitt",
  "Weber",
  "Fontana",
  "Rangel",
  "Brum",
];
const ORIGINS: [string, number][] = [
  ["Instagram", 0.41],
  ["WhatsApp direto", 0.28],
  ["Indicação", 0.17],
  ["Google", 0.09],
  ["Site", 0.05],
];

const OPENERS = [
  "Oi! Vi no Instagram sobre {p}. Como funciona?",
  "Boa tarde! Quanto custa {p}?",
  "Olá, queria saber mais sobre {p}.",
  "Oi, vocês fazem {p}? Tem horário essa semana?",
  "Oi! Uma amiga indicou a clínica. Queria fazer {p}.",
];
const ANA_INFO = [
  "Oi, {n}! Sou a Ana, da Clínica Aurora. {P} começa com uma avaliação rápida, sem custo. Posso te explicar como funciona?",
  "Olá, {n}! Aqui é a Ana, da Clínica Aurora. Fazemos sim! Antes, uma avaliação curta com a Dra. Helena define o melhor protocolo para você.",
];
const CONTACT_QUAL = [
  "Pode ser no Centro. Tenho mais tempo à tarde.",
  "Prefiro a Zona Sul, de manhã.",
  "Quanto tempo leva?",
  "Dói muito?",
  "Tem como parcelar?",
];
const ANA_QUAL = [
  "Perfeito! A sessão dura cerca de {d} minutos. Prefere manhã ou tarde?",
  "Entendi. Dá para parcelar em até 6 vezes no cartão. Quer que eu veja um horário?",
  "É bem tranquilo, usamos anestésico tópico. Qual unidade fica melhor para você, Centro ou Zona Sul?",
];
const ANA_HANDOFF = [
  "Ótimo! Vou pedir para a equipe confirmar o horário com você em instantes.",
  "Anotei seu pedido. Alguém da equipe vai confirmar o horário com você.",
];
const TEAM_CONFIRM = [
  "Oi, {n}! Confirmado para {dia} às {h}. Chegue 10 minutinhos antes para a ficha.",
  "Tudo certo, {n}! Sua avaliação está marcada para {dia}, {h}.",
];
const CONTACT_THANKS = ["Obrigada!", "Perfeito, até lá!", "Combinado 😊", "Ótimo, obrigada!"];
const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/* ── Montagem ─────────────────────────────────────────────────────────── */

export function createDb(now: number, plan: Plan, connection: "connected" | "disconnected"): Db {
  const rand = mulberry32(20261207);
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)] as T;
  const between = (a: number, b: number) => a + rand() * (b - a);
  const today = localMidnight(now);
  const at = (dayOffset: number, h: number, m = 0) => today + dayOffset * DAY + h * HOUR + m * MIN;
  let seq = 0;
  const id = (p: string) => `${p}_${(++seq).toString(36)}`;

  const db: Db = {
    users: [
      {
        id: ME_ID,
        name: "Rafael Moreira",
        email: "admin@exemplo.com",
        password: MOCK_PASSWORD,
        role: "user",
      },
      {
        id: "u_helena",
        name: "Dra. Helena Prado",
        email: "helena@exemplo.com",
        password: MOCK_PASSWORD,
        role: "user",
      },
      {
        id: "u_bruna",
        name: "Bruna Teixeira",
        email: "bruna@exemplo.com",
        password: MOCK_PASSWORD,
        role: "user",
      },
      {
        id: "u_caio",
        name: "Caio Lima",
        email: "caio@exemplo.com",
        password: MOCK_PASSWORD,
        role: "user",
      },
      {
        id: "u_matheus",
        name: "Matheus",
        email: "matheus@exemplo.com",
        password: MOCK_PASSWORD,
        role: "superadmin",
        twoFactorEnabled: true,
      },
      {
        id: "u_lara",
        name: "Lara Fontes",
        email: "lara@exemplo.com",
        password: MOCK_PASSWORD,
        role: "user",
      },
      {
        id: "u_otavio",
        name: "Otávio Serra",
        email: "otavio@exemplo.com",
        password: MOCK_PASSWORD,
        role: "user",
      },
    ],
    orgs: [
      {
        id: ORG_ID,
        name: "Clínica Aurora",
        slug: "clinica-aurora",
        plan,
        timezone: "America/Sao_Paulo",
        logoUrl: null,
        limitOverrides: {},
        createdAt: iso(now - 120 * DAY),
      },
      {
        id: "org_bela",
        name: "Studio Bela Forma",
        slug: "studio-bela-forma",
        plan: "essencial",
        timezone: "America/Sao_Paulo",
        logoUrl: null,
        limitOverrides: {},
        createdAt: iso(now - 40 * DAY),
      },
      {
        id: "org_sorriso",
        name: "Odonto Sorriso Leve",
        slug: "odonto-sorriso-leve",
        plan: "profissional",
        timezone: "America/Sao_Paulo",
        logoUrl: null,
        limitOverrides: { users: 7 },
        createdAt: iso(now - 75 * DAY),
      },
    ],
    members: [
      {
        id: "m_rafael",
        orgId: ORG_ID,
        userId: ME_ID,
        role: "admin",
        active: true,
        createdAt: iso(now - 120 * DAY),
      },
      {
        id: "m_helena",
        orgId: ORG_ID,
        userId: "u_helena",
        role: "usuario",
        active: true,
        createdAt: iso(now - 110 * DAY),
      },
      {
        id: "m_bruna",
        orgId: ORG_ID,
        userId: "u_bruna",
        role: "usuario",
        active: true,
        createdAt: iso(now - 90 * DAY),
      },
      {
        id: "m_caio",
        orgId: ORG_ID,
        userId: "u_caio",
        role: "usuario",
        active: false,
        createdAt: iso(now - 100 * DAY),
      },
      {
        id: "m_lara",
        orgId: "org_bela",
        userId: "u_lara",
        role: "admin",
        active: true,
        createdAt: iso(now - 40 * DAY),
      },
      {
        id: "m_otavio",
        orgId: "org_sorriso",
        userId: "u_otavio",
        role: "admin",
        active: true,
        createdAt: iso(now - 75 * DAY),
      },
    ],
    invitations: [
      {
        id: "inv_julia",
        orgId: ORG_ID,
        email: "julia@exemplo.com",
        role: "usuario",
        status: "pending",
        expiresAt: iso(now + 5 * DAY),
        createdAt: iso(now - 2 * DAY),
      },
    ],
    connections: [
      {
        id: "c_aurora",
        orgId: ORG_ID,
        instanceName: "aurora-principal",
        provider: "uazapi",
        phone: phoneFor(100),
        profileName: "Clínica Aurora",
        status: connection,
        lastEventAt: iso(now - 12_000),
        createdAt: iso(now - 120 * DAY),
      },
      {
        id: "c_aurora_sul",
        orgId: ORG_ID,
        instanceName: "aurora-zona-sul",
        provider: "evolution",
        phone: null,
        profileName: null,
        status: "disconnected",
        lastEventAt: null,
        createdAt: iso(now - 3 * DAY),
      },
      {
        id: "c_bela",
        orgId: "org_bela",
        instanceName: "bela-forma",
        provider: "evolution",
        phone: phoneFor(200),
        profileName: "Studio Bela Forma",
        status: "disconnected",
        lastEventAt: iso(now - 26 * HOUR),
        createdAt: iso(now - 40 * DAY),
      },
      {
        id: "c_sorriso",
        orgId: "org_sorriso",
        instanceName: "sorriso-leve",
        provider: "evolution",
        phone: phoneFor(300),
        profileName: "Odonto Sorriso Leve",
        status: "connected",
        lastEventAt: iso(now - 4 * MIN),
        createdAt: iso(now - 75 * DAY),
      },
    ],
    contacts: [],
    conversations: [],
    messages: [],
    pipelines: [],
    deals: [],
    timeline: [],
    appointments: [],
    locations: [
      {
        id: "loc_centro",
        orgId: ORG_ID,
        name: "Centro",
        address: "Rua das Camélias, 120 – Centro",
        openingHours: {
          "1": [{ start: "09:00", end: "19:00" }],
          "2": [{ start: "09:00", end: "19:00" }],
          "3": [{ start: "09:00", end: "19:00" }],
          "4": [{ start: "09:00", end: "19:00" }],
          "5": [{ start: "09:00", end: "19:00" }],
          "6": [{ start: "09:00", end: "13:00" }],
        },
      },
      {
        id: "loc_sul",
        orgId: ORG_ID,
        name: "Zona Sul",
        address: "Av. Beira-Mar, 845 – Zona Sul",
        openingHours: {
          "2": [{ start: "10:00", end: "18:00" }],
          "3": [{ start: "10:00", end: "18:00" }],
          "4": [{ start: "10:00", end: "18:00" }],
          "5": [{ start: "10:00", end: "18:00" }],
          "6": [{ start: "09:00", end: "14:00" }],
        },
      },
    ],
    agents: [
      {
        id: AGENT_ID,
        orgId: ORG_ID,
        name: "Ana",
        pipelineId: ANA_PIPELINE,
        stageMap: Object.fromEntries(ANA_STAGES.map((s) => [s.key, s.key])),
        fieldMap: {
          procedimento: "procedimento",
          unidade: "unidade",
          temperatura: "temperatura",
          pre_reserva: "pre_reserva",
        },
        active: true,
        lastEventAt: iso(now - 3 * MIN),
        lastError: null,
        webhookUrl: "https://n8n.exemplo.com/webhook/nexo-assumir",
        webhookSecretSet: true,
      },
      {
        id: "agent_sorriso",
        orgId: "org_sorriso",
        name: "Sofia",
        pipelineId: "p_sorriso",
        stageMap: { novo: "novo", agendado: "agendado" },
        fieldMap: {},
        active: true,
        lastEventAt: iso(now - 50 * MIN),
        lastError: null,
      },
    ],
    apiKeys: [
      {
        id: "key_ana_1",
        agentId: AGENT_ID,
        prefix: "nexo_a8F2kQ9",
        createdAt: iso(now - 60 * DAY),
        lastUsedAt: iso(now - 3 * MIN),
        revokedAt: null,
      },
      {
        id: "key_ana_0",
        agentId: AGENT_ID,
        prefix: "nexo_Zt71mPc",
        createdAt: iso(now - 90 * DAY),
        lastUsedAt: iso(now - 61 * DAY),
        revokedAt: iso(now - 60 * DAY),
      },
      {
        id: "key_sorriso",
        agentId: "agent_sorriso",
        prefix: "nexo_Q2wE9rT",
        createdAt: iso(now - 70 * DAY),
        lastUsedAt: iso(now - 50 * MIN),
        revokedAt: null,
      },
    ],
    googleLinks: [
      {
        userId: "u_helena",
        email: "helena.prado@exemplo.com",
        calendarId: "primary",
        calendarName: "Helena Prado",
        lastSyncAt: iso(now - 6 * MIN),
        lastError: null,
      },
    ],
    googleBlocks: [],
    webhookEvents: [
      {
        id: "ev_1",
        orgId: ORG_ID,
        source: "uazapi",
        event: "messages",
        origin: "aurora-principal",
        receivedAt: iso(now - 47 * MIN),
        processedAt: null,
        error: "Falha ao baixar a mídia: tempo esgotado depois de 30 s",
      },
      {
        id: "ev_2",
        orgId: "org_bela",
        source: "evolution",
        event: "connection.update",
        origin: "bela-forma",
        receivedAt: iso(now - 26 * HOUR),
        processedAt: null,
        error: "Instância não encontrada na Evolution",
      },
      {
        id: "ev_3",
        orgId: ORG_ID,
        source: "agent_api",
        event: "lead.updated",
        origin: "Ana",
        receivedAt: iso(now - 5 * HOUR),
        processedAt: null,
        error: 'status_funil desconhecido: "reagendado" (sem etapa no mapa do agente)',
      },
      {
        id: "ev_4",
        orgId: "org_sorriso",
        source: "agent_api",
        event: "lead.updated",
        origin: "Sofia",
        receivedAt: iso(now - 30 * HOUR),
        processedAt: null,
        error: "Telefone ausente no evento",
      },
    ],
  };

  /* Pipelines */
  const mkPipeline = (
    pid: string,
    orgId: string,
    name: string,
    stages: Omit<DbStage, "id">[],
    isDefault: boolean,
    auto: boolean,
    createdAt: number,
  ): DbPipeline => ({
    id: pid,
    orgId,
    name,
    isDefault,
    autoCreateDeals: auto,
    archivedAt: null,
    createdAt: iso(createdAt),
    stages: stages.map((s) => ({ ...s, id: `${pid}_${s.key}` })),
  });
  db.pipelines.push(
    mkPipeline(ANA_PIPELINE, ORG_ID, "Atendimento Ana", ANA_STAGES, true, true, now - 120 * DAY),
    mkPipeline("p_pos", ORG_ID, "Pós-venda e retorno", POS_STAGES, false, false, now - 80 * DAY),
    mkPipeline("p_bela", "org_bela", "Vendas", ANA_STAGES.slice(0, 5), true, true, now - 40 * DAY),
    mkPipeline(
      "p_sorriso",
      "org_sorriso",
      "Atendimento Sofia",
      [
        { key: "novo", name: "Novo", color: "#2F6FB0", order: 0, kind: "open", isInitial: true },
        {
          key: "agendado",
          name: "Agendado",
          color: "#2E8B57",
          order: 1,
          kind: "won",
          isInitial: false,
        },
      ],
      true,
      true,
      now - 75 * DAY,
    ),
  );
  const ana = db.pipelines[0] as DbPipeline;
  const pos = db.pipelines[1] as DbPipeline;
  const stage = (p: DbPipeline, key: string) => p.stages.find((s) => s.key === key) as DbStage;

  const userName = (uid: string) => db.users.find((u) => u.id === uid)?.name ?? "";
  const agentAuthor: MessageAuthor = { type: "agent", id: AGENT_ID, name: "Ana" };
  const userAuthor = (uid: string): MessageAuthor => ({
    type: "user",
    id: uid,
    name: userName(uid),
  });
  const sys: DbTimeline["author"] = { type: "system" };
  const anaBy: DbTimeline["author"] = { type: "agent", id: AGENT_ID, name: "Ana" };
  const meBy: DbTimeline["author"] = { type: "user", id: ME_ID, name: userName(ME_ID) };

  /* Helpers de montagem */
  let phoneSeq = 0;
  const addContact = (
    name: string,
    createdAt: number,
    origin: string,
    tags: string[],
  ): DbContact => {
    const c: DbContact = {
      id: id("ct"),
      orgId: ORG_ID,
      name,
      phone: phoneFor(++phoneSeq),
      email: null,
      origin,
      tags,
      notes: null,
      optIn: null,
      fields: {},
      ai: null,
      createdAt: iso(createdAt),
    };
    db.contacts.push(c);
    return c;
  };
  const addConversation = (c: DbContact, partial: Partial<DbConversation> = {}): DbConversation => {
    const conv: DbConversation = {
      id: id("cv"),
      orgId: ORG_ID,
      contactId: c.id,
      connectionId: "c_aurora",
      status: "aberta",
      assignedTo: null,
      unread: 0,
      lastMessageAt: c.createdAt,
      aiHandling: false,
      ...partial,
    };
    db.conversations.push(conv);
    return conv;
  };
  const addMessage = (
    conv: DbConversation,
    author: MessageAuthor,
    ts: number,
    text: string | null,
    extra: Partial<DbMessage> = {},
  ): DbMessage => {
    const out = author.type !== "contact";
    const m: DbMessage = {
      id: id("msg"),
      orgId: ORG_ID,
      conversationId: conv.id,
      direction: out ? "out" : "in",
      author,
      type: "text",
      text,
      media: null,
      status: out ? (ts < now - 10 * MIN ? "lida" : "entregue") : null,
      error: null,
      sentAt: iso(ts),
      ...extra,
    };
    db.messages.push(m);
    if (ts >= new Date(conv.lastMessageAt).getTime()) conv.lastMessageAt = iso(ts);
    return m;
  };
  const addTimeline = (c: DbContact, deal: DbDeal | null, ev: TimelineInput) => {
    db.timeline.push({
      ...ev,
      id: id("tl"),
      orgId: ORG_ID,
      contactId: c.id,
      dealId: deal?.id ?? null,
    } as DbTimeline);
  };
  const moveDeal = (
    c: DbContact,
    deal: DbDeal,
    toKey: string,
    ts: number,
    by: DbTimeline["author"],
    pipeline = ana,
  ) => {
    const from = pipeline.stages.find((s) => s.id === deal.stageId) ?? null;
    const to = stage(pipeline, toKey);
    addTimeline(c, deal, {
      type: "etapa",
      occurredAt: iso(ts),
      author: by,
      data: {
        pipelineName: pipeline.name,
        from: from ? { name: from.name, color: from.color } : null,
        to: { name: to.name, color: to.color },
        fromPipelineName: null,
        note: null,
      },
    } as TimelineInput);
    deal.stageId = to.id;
    deal.enteredStageAt = iso(ts);
  };
  const newDeal = (
    c: DbContact,
    conv: DbConversation | null,
    proc: Proc,
    pipeline: DbPipeline,
    ts: number,
    origin: DbDeal["origin"],
  ): DbDeal => {
    const d: DbDeal = {
      id: id("dl"),
      orgId: ORG_ID,
      pipelineId: pipeline.id,
      stageId: "",
      contactId: c.id,
      conversationId: conv?.id ?? null,
      title: c.name,
      value: null,
      assignedTo: null,
      tags: [],
      fields: { procedimento: proc.name },
      origin,
      handoff: null,
      enteredStageAt: iso(ts),
      createdAt: iso(ts),
    };
    db.deals.push(d);
    return d;
  };
  const handoff = (
    c: DbContact,
    deal: DbDeal,
    ts: number,
    to: string,
    reason: string,
    preReserva: string | null,
  ): Handoff => {
    const h: Handoff = { active: true, to, reason, since: iso(ts) };
    deal.handoff = h;
    addTimeline(c, deal, {
      type: "handoff",
      occurredAt: iso(ts),
      author: anaBy,
      data: { active: true, to, reason, preReserva },
    } as TimelineInput);
    return h;
  };
  const setAi = (
    c: DbContact,
    deal: DbDeal,
    ts: number,
    temp: Temperature,
    unidade: string,
    preReserva: string | null,
  ) => {
    const st = ana.stages.find((s) => s.id === deal.stageId);
    c.ai = {
      procedimento: deal.fields.procedimento ?? null,
      unidade,
      temperatura: temp,
      statusFunil: st?.key ?? null,
      handoff: deal.handoff,
      preReserva,
      optInFollowup: rand() > 0.3,
      updatedAt: iso(ts),
    };
    deal.fields = {
      ...deal.fields,
      unidade,
      temperatura: temp,
      ...(preReserva ? { pre_reserva: preReserva } : {}),
    };
  };
  const addAppointment = (
    c: DbContact,
    deal: DbDeal | null,
    startsAt: number,
    proc: Proc,
    status: DbAppointment["status"],
    locationId: string,
    proId: string,
  ): DbAppointment => {
    const a: DbAppointment = {
      id: id("ag"),
      orgId: ORG_ID,
      contactId: c.id,
      dealId: deal?.id ?? null,
      professionalId: proId,
      locationId,
      startsAt: iso(startsAt),
      durationMin: proc.duration,
      subject: proc.name,
      notes: null,
      status,
      sync: proId === "u_helena" ? { status: "ok", error: null } : null,
    };
    db.appointments.push(a);
    const loc = db.locations.find((l) => l.id === locationId);
    addTimeline(c, deal, {
      type: "agendamento",
      occurredAt: iso(Math.min(startsAt - 2 * DAY, now - 5 * MIN)),
      author: meBy,
      data: {
        appointmentId: a.id,
        action: "criado",
        startsAt: a.startsAt,
        status,
        subject: a.subject,
        locationName: loc?.name ?? "",
      },
    } as TimelineInput);
    return a;
  };

  /* ── Conversas escritas à mão (as do layout) ── */
  type Who = "c" | "ana" | "team" | `u:${string}`;
  type Script = [who: Who, minutesAgo: number, text: string | null, extra?: Partial<DbMessage>];
  const authorOf = (who: Who): MessageAuthor => {
    if (who === "c") return { type: "contact" };
    if (who === "ana") return agentAuthor;
    if (who === "team") return { type: "team_phone" };
    return userAuthor(who.slice(2));
  };
  const scripted = (opts: {
    name: string;
    origin: string;
    unit: "Centro" | "Zona Sul";
    proc: number;
    stages: [string, number][];
    msgs: Script[];
    temp: Temperature;
    assigned?: string;
    handoffAt?: [number, string, string, string | null];
    unread?: number;
    pipeline?: DbPipeline;
    extraTags?: string[];
    appointment?: [number, number, number, DbAppointment["status"], string?];
  }) => {
    const proc = PROCEDURES[opts.proc] as Proc;
    const firstAgo = Math.max(...opts.msgs.map((m) => m[1]), ...opts.stages.map((s) => s[1]));
    const created = now - firstAgo * MIN - 2 * MIN;
    const c = addContact(opts.name, created, opts.origin, [
      opts.unit,
      proc.tag,
      ...(opts.extraTags ?? []),
    ]);
    const conv = addConversation(c, {
      assignedTo: opts.assigned ?? null,
      unread: opts.unread ?? 0,
    });
    const pipeline = opts.pipeline ?? ana;
    const deal = newDeal(c, conv, proc, pipeline, created, pipeline === ana ? "agent" : "manual");
    deal.assignedTo = opts.assigned ?? null;
    deal.tags = [opts.unit, ...(opts.extraTags ?? [])];
    addTimeline(c, deal, {
      type: "sistema",
      occurredAt: iso(created),
      author: sys,
      data: { text: "Contato criado pela primeira mensagem no WhatsApp" },
    } as TimelineInput);
    for (const [key, ago] of opts.stages)
      moveDeal(c, deal, key, now - ago * MIN, deal.stageId ? anaBy : sys, pipeline);
    for (const [who, ago, text, extra] of opts.msgs)
      addMessage(conv, authorOf(who), now - ago * MIN, text, extra);
    if (opts.handoffAt) {
      const [ago, to, reason, pre] = opts.handoffAt;
      handoff(c, deal, now - ago * MIN, to, reason, pre);
    }
    const st = pipeline.stages.find((s) => s.id === deal.stageId);
    if (st && st.order >= 2 && st.kind !== "lost") deal.value = proc.value;
    if (pipeline === ana) {
      const lastStageAgo = Math.min(...opts.stages.map((s) => s[1]));
      setAi(c, deal, now - lastStageAgo * MIN, opts.temp, opts.unit, opts.handoffAt?.[3] ?? null);
    }
    if (opts.appointment) {
      const [dayOff, h, m, status, pro] = opts.appointment;
      addAppointment(
        c,
        deal,
        at(dayOff, h, m),
        proc,
        status,
        opts.unit === "Centro" ? "loc_centro" : "loc_sul",
        pro ?? "u_helena",
      );
    }
    return { c, conv, deal };
  };

  const nowLocalHour = new Date(now - TZ_OFFSET).getUTCHours();
  // horários de hoje ainda à frente (para "Próximos agendamentos")
  const soon = (plusH: number): [number, number] => [
    Math.min(18, Math.max(9, nowLocalHour + plusH)),
    plusH % 2 === 0 ? 0 : 30,
  ];
  const [h1, m1] = soon(1);
  const [h2, m2] = soon(2);
  const hm = (h: number, m: number) =>
    `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  const dayName = (off: number) => WEEKDAYS[localWeekday(today + off * DAY)] as string;
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  scripted({
    name: "Mariana Souza",
    origin: "Instagram",
    unit: "Centro",
    proc: 0,
    temp: "quente",
    assigned: ME_ID,
    stages: [
      ["novo", 27],
      ["informado", 26],
      ["qualificado", 24],
      ["pre_reservado", 23],
    ],
    handoffAt: [
      23,
      "Rafael",
      "pedido de agendamento",
      `${cap(dayName(2))} à tarde, Centro, pode ser 15h`,
    ],
    msgs: [
      ["c", 27, "Oi! Vi o anúncio da limpeza de pele. Como funciona?"],
      [
        "ana",
        26,
        "Oi, Mariana! Sou a Ana, da Clínica Aurora. A limpeza de pele profunda começa com uma avaliação rápida da sua pele, sem custo. Você prefere a unidade Centro ou Zona Sul?",
      ],
      ["c", 25, `Centro. Tem horário ${dayName(2)} à tarde?`],
      [
        "ana",
        24,
        "Tenho sim! Vou pedir para o Rafael confirmar o horário com você. Pode ser às 15h?",
      ],
      ["c", 15, "Pode sim!"],
      [
        `u:${ME_ID}`,
        12,
        `Oi, Mariana! Rafael aqui. ${cap(dayName(2))} às 15h está reservado para você no Centro. Consegue chegar 10 minutinhos antes para a ficha?`,
      ],
    ],
  });
  scripted({
    name: "Carla Menezes",
    origin: "Instagram",
    unit: "Centro",
    proc: 1,
    temp: "quente",
    stages: [
      ["novo", 3 * 1440],
      ["informado", 3 * 1440 - 5],
      ["qualificado", 2 * 1440],
      ["pre_reservado", 2 * 1440 - 30],
      ["confirmado", 1440],
    ],
    appointment: [0, h1, m1, "confirmado"],
    msgs: [
      ["c", 3 * 1440, "Oi! Queria saber da toxina botulínica, quanto custa?"],
      [
        "ana",
        3 * 1440 - 1,
        "Oi, Carla! Sou a Ana, da Clínica Aurora. O valor depende das áreas, por isso começamos com uma avaliação sem custo com a Dra. Helena. Quer agendar?",
      ],
      ["c", 2 * 1440, "Quero sim, pode ser no Centro"],
      [
        "ana",
        1440,
        `Prontinho, Carla! Sua avaliação ficou para hoje às ${hm(h1, m1)} com a Dra. Helena, no Centro.`,
      ],
      ["c", 40, "Oi, confirmo minha avaliação de hoje 😊"],
      ["ana", 38, "Perfeito, Carla! Está tudo certo. Posso te explicar como funciona a avaliação?"],
    ],
  });
  scripted({
    name: "Juliana Ramos",
    origin: "Indicação",
    unit: "Zona Sul",
    proc: 2,
    temp: "morno",
    stages: [
      ["novo", 5 * 1440],
      ["informado", 5 * 1440 - 3],
      ["qualificado", 4 * 1440],
      ["pre_reservado", 2 * 1440],
      ["confirmado", 49],
    ],
    handoffAt: [2 * 1440, "Equipe", "pedido de agendamento", "Hoje à tarde, Zona Sul"],
    appointment: [0, h2, m2, "confirmado"],
    msgs: [
      ["c", 5 * 1440, "Olá! A Carol me indicou vocês para o preenchimento labial."],
      [
        "ana",
        5 * 1440 - 2,
        "Oi, Juliana! Que bom que a Carol indicou. Antes do preenchimento fazemos uma avaliação sem custo. Qual unidade fica melhor?",
      ],
      ["c", 4 * 1440, "Zona Sul"],
      ["c", 52, "Bom dia! Está confirmado para hoje?"],
      ["team", 49, `Confirmado, te espero às ${h2}h`],
    ],
  });
  scripted({
    name: "Patrícia Lemos",
    origin: "WhatsApp direto",
    unit: "Centro",
    proc: 3,
    temp: "quente",
    assigned: ME_ID,
    unread: 2,
    stages: [
      ["novo", 9 * 1440],
      ["informado", 9 * 1440 - 5],
      ["qualificado", 8 * 1440],
      ["pre_reservado", 7 * 1440],
      ["confirmado", 6 * 1440],
    ],
    handoffAt: [41, "Rafael", "pedido de remarcação", "Sexta, mesmo horário"],
    appointment: [1, 10, 0, "confirmado"],
    msgs: [
      ["c", 9 * 1440, "Oi, quero fazer bioestimulador. Como funciona?"],
      [
        "ana",
        9 * 1440 - 4,
        "Oi, Patrícia! O bioestimulador estimula o colágeno da pele aos poucos. A Dra. Helena avalia antes. Quer marcar?",
      ],
      [`u:${ME_ID}`, 6 * 1440, "Patrícia, ficou marcado para amanhã às 10h no Centro."],
      ["c", 42, "Oi Rafael, surgiu um imprevisto"],
      ["c", 40, "Consigo remarcar pra sexta?"],
    ],
  });
  scripted({
    name: "Roberta Dias",
    origin: "Google",
    unit: "Zona Sul",
    proc: 5,
    temp: "morno",
    stages: [
      ["novo", 70],
      ["informado", 69],
      ["qualificado", 64],
    ],
    msgs: [
      ["c", 70, "Boa tarde, vocês fazem microagulhamento?"],
      [
        "ana",
        69,
        "Fazemos sim, Roberta! Sou a Ana, da Clínica Aurora. Você já fez antes ou seria a primeira vez?",
      ],
      ["c", 66, "Primeira vez. Tenho algumas manchas de acne"],
      [
        "ana",
        63,
        "Perfeito, Roberta. A avaliação é sem custo e dura cerca de 40 minutos. Prefere manhã ou tarde?",
      ],
    ],
  });
  scripted({
    name: "Fernanda Koch",
    origin: "Instagram",
    unit: "Centro",
    proc: 0,
    temp: "quente",
    assigned: ME_ID,
    stages: [
      ["novo", 12 * 1440],
      ["informado", 12 * 1440 - 3],
      ["qualificado", 11 * 1440],
      ["pre_reservado", 10 * 1440],
      ["confirmado", 9 * 1440],
      ["pos_atendimento", 2 * 1440],
    ],
    appointment: [-2, 15, 0, "realizado", "u_bruna"],
    msgs: [
      ["c", 12 * 1440, "Oi! Quero agendar uma limpeza de pele"],
      [
        "ana",
        12 * 1440 - 2,
        "Oi, Fernanda! Claro. Qual unidade e período ficam melhores para você?",
      ],
      ["c", 1500, "Amei o resultado da limpeza! Quando posso fazer de novo?"],
      [
        `u:${ME_ID}`,
        1470,
        "Que bom, Fernanda! O ideal é a cada 30 dias. Combinado! Qualquer coisa é só chamar.",
      ],
    ],
  });
  scripted({
    name: "Tatiane Alves",
    origin: "Instagram",
    unit: "Centro",
    proc: 4,
    temp: "frio",
    stages: [
      ["novo", 1520],
      ["informado", 1515],
    ],
    msgs: [
      ["c", 1520, "Oi, quanto é o peeling?"],
      [
        "ana",
        1515,
        "Oi, Tatiane! Vi que você perguntou sobre o peeling químico. Posso te contar como funciona?",
      ],
    ],
  });
  scripted({
    name: "Vanessa Prates",
    origin: "Instagram",
    unit: "Centro",
    proc: 2,
    temp: "morno",
    assigned: "u_helena",
    stages: [
      ["novo", 180],
      ["informado", 178],
      ["qualificado", 120],
    ],
    handoffAt: [30, "Dra. Helena", "dúvida clínica", null],
    msgs: [
      ["c", 180, "Oi! Queria fazer preenchimento labial"],
      [
        "ana",
        178,
        "Oi, Vanessa! Sou a Ana. O preenchimento começa com uma avaliação sem custo. Alguma dúvida antes?",
      ],
      ["c", 31, "Posso fazer estando amamentando?"],
      ["ana", 30, "Essa pergunta é para a Dra. Helena. Já passei para ela, tá?"],
      ["c", 22, "Tá bom, fico no aguardo"],
    ],
    unread: 1,
  });
  scripted({
    name: "Bianca Moura",
    origin: "Indicação",
    unit: "Zona Sul",
    proc: 1,
    temp: "morno",
    stages: [
      ["novo", 50],
      ["informado", 49],
      ["qualificado", 30],
    ],
    handoffAt: [17, "Equipe", "dúvida clínica", null],
    msgs: [
      ["c", 50, "Oi, queria fazer botox na testa"],
      [
        "ana",
        49,
        "Oi, Bianca! Sou a Ana. Fazemos sim, com avaliação sem custo antes. Qual unidade prefere?",
      ],
      ["c", 31, "Zona Sul"],
      ["ana", 30, "Ótimo! Tem alguma condição de saúde que a gente precise saber?"],
      ["c", 16, "Tenho alergia a lidocaína, tem problema?"],
    ],
    unread: 1,
  });
  scripted({
    name: "Paulo Ribeiro",
    origin: "Google",
    unit: "Centro",
    proc: 7,
    temp: "quente",
    stages: [
      ["novo", 80],
      ["informado", 79],
      ["qualificado", 40],
    ],
    handoffAt: [18, "Equipe", "negociação de valor", null],
    msgs: [
      ["c", 80, "Boa tarde. Quanto fica a harmonização facial completa?"],
      [
        "ana",
        79,
        "Oi, Paulo! Sou a Ana. A harmonização é planejada na avaliação, sem custo, com a Dra. Helena. Quer agendar?",
      ],
      ["c", 41, "Quero, mas antes preciso saber do pagamento"],
      ["ana", 40, "Claro! Vou chamar a equipe para te passar as condições."],
      ["c", 17, "Vocês parcelam em quantas vezes?"],
    ],
    unread: 1,
  });
  scripted({
    name: "Letícia Prado",
    origin: "WhatsApp direto",
    unit: "Centro",
    proc: 7,
    temp: "quente",
    assigned: "u_bruna",
    stages: [
      ["novo", 3 * 1440],
      ["informado", 3 * 1440 - 3],
      ["qualificado", 2 * 1440],
      ["pre_reservado", 1440],
    ],
    handoffAt: [1440, "Bruna", "envio de orçamento", "Próxima semana, Centro"],
    msgs: [
      ["c", 3 * 1440, "Oi, quero fazer harmonização. Pode me mandar um orçamento?"],
      ["ana", 3 * 1440 - 2, "Oi, Letícia! Claro. A Bruna vai te enviar o orçamento detalhado."],
      [
        "u:u_bruna",
        95,
        null,
        {
          type: "document",
          media: {
            url: null,
            mimetype: "application/pdf",
            fileName: "orcamento-harmonizacao.pdf",
            size: 182_400,
            durationSec: null,
          },
        },
      ],
      [
        "u:u_bruna",
        94,
        "Segue o orçamento que conversamos. Qualquer dúvida me chama!",
        { status: "falhou", error: "O WhatsApp não confirmou o envio." },
      ],
    ],
  });
  scripted({
    name: "Gustavo Reis",
    origin: "Indicação",
    unit: "Centro",
    proc: 6,
    temp: "morno",
    pipeline: pos,
    unread: 1,
    stages: [
      ["retorno_agendado", 20 * 1440],
      ["em_acompanhamento", 10 * 1440],
    ],
    msgs: [
      [`u:${ME_ID}`, 3 * 1440, "Oi, Gustavo! Como você está depois das sessões de drenagem?"],
      [
        "c",
        125,
        null,
        {
          type: "audio",
          media: {
            url: null,
            mimetype: "audio/wav",
            fileName: null,
            size: 48_000,
            durationSec: 23,
          },
        },
      ],
      ["c", 124, "Mandei um áudio explicando, acho que quero fechar mais um pacote"],
    ],
  });
  scripted({
    name: "Helena Dutra",
    origin: "Instagram",
    unit: "Zona Sul",
    proc: 4,
    temp: "morno",
    stages: [
      ["novo", 200],
      ["informado", 199],
      ["qualificado", 150],
    ],
    msgs: [
      ["c", 200, "Oi! Olha como está minha pele, o peeling resolve?"],
      [
        "c",
        199,
        null,
        {
          type: "image",
          media: {
            url: null,
            mimetype: "image/svg+xml",
            fileName: "pele.svg",
            size: 64_000,
            durationSec: null,
          },
        },
      ],
      [
        "ana",
        198,
        "Oi, Helena! Obrigada por mandar a foto. Quem avalia é a Dra. Helena Prado, mas o peeling costuma ajudar bastante nas manchas. Quer marcar uma avaliação sem custo?",
      ],
      ["c", 152, "Quero sim. Pode ser sábado de manhã?"],
      ["ana", 150, "Sábado de manhã temos horário na Zona Sul. Vou reservar para você!"],
    ],
  });

  /* ── Contatos gerados: 60 dias de histórico ── */
  const used = new Set(db.contacts.map((c) => c.name));
  const pickOrigin = () => {
    let r = rand();
    for (const [o, p] of ORIGINS) {
      if (r < p) return o;
      r -= p;
    }
    return "Instagram";
  };
  for (let i = 0; i < 112; i++) {
    let name = `${pick(FIRST)} ${pick(LAST)}`;
    while (used.has(name)) name = `${pick(FIRST)} ${pick(LAST)}`;
    used.add(name);
    // mais contatos recentes que antigos
    const ageDays = 60 * rand() ** 1.25;
    let t0 = now - ageDays * DAY - between(10, 50) * MIN;
    const localHour = new Date(t0 - TZ_OFFSET).getUTCHours();
    if (localHour < 8) t0 += (9 - localHour) * HOUR;
    if (localHour > 21) t0 -= 3 * HOUR;
    t0 = Math.min(t0, now - 5 * MIN);
    const proc = pick(PROCEDURES);
    const unit = rand() < 0.64 ? "Centro" : "Zona Sul";
    const origin = pickOrigin();
    const c = addContact(name, t0, origin, [unit, proc.tag, ...(rand() < 0.08 ? ["VIP"] : [])]);
    const [fn = "", ln = ""] = name.split(" ");
    if (rand() < 0.35)
      c.email = `${stripAccents(fn).toLowerCase()}.${stripAccents(ln).toLowerCase()}@exemplo.com`;
    const conv = addConversation(c);
    const deal = newDeal(c, conv, proc, ana, t0, "auto");
    deal.tags = [unit];
    addTimeline(c, deal, {
      type: "sistema",
      occurredAt: iso(t0),
      author: sys,
      data: { text: "Contato criado pela primeira mensagem no WhatsApp" },
    } as TimelineInput);
    moveDeal(c, deal, "novo", t0, sys);
    const fillText = (s: string) =>
      s
        .replace("{p}", proc.name.toLowerCase())
        .replace("{P}", proc.name)
        .replace("{n}", fn)
        .replace("{d}", String(proc.duration));
    addMessage(conv, { type: "contact" }, t0, fillText(pick(OPENERS)));

    let t = t0 + between(0.3, 2) * MIN;
    const steps: [string, number, number][] = [
      ["informado", 0.82, 0],
      ["qualificado", 0.7, between(0.2, 20) * HOUR],
      ["pre_reservado", 0.8, between(0.3, 2.5) * DAY],
      ["confirmado", 0.78, between(0.1, 1.5) * DAY],
    ];
    let reached = "novo";
    let preReserva: string | null = null;
    let apptAt: number | null = null;
    for (const [key, p, gap] of steps) {
      const when = t + gap;
      if (when >= now - MIN || rand() > p) break;
      t = when;
      if (key === "informado") {
        addMessage(conv, agentAuthor, t, fillText(pick(ANA_INFO)));
      } else if (key === "qualificado") {
        addMessage(conv, { type: "contact" }, t - 3 * MIN, pick(CONTACT_QUAL));
        addMessage(conv, agentAuthor, t, fillText(pick(ANA_QUAL)));
      } else if (key === "pre_reservado") {
        const wd = pick(["terça", "quarta", "quinta", "sexta"]);
        const per = pick(["tarde", "manhã"]);
        addMessage(
          conv,
          { type: "contact" },
          t - 4 * MIN,
          `Pode ser ${unit === "Centro" ? "no Centro" : "na Zona Sul"}, ${wd} à ${per}`,
        );
        addMessage(conv, agentAuthor, t, pick(ANA_HANDOFF));
        preReserva = `${cap(wd)} à ${per}, ${unit}`;
      } else if (key === "confirmado") {
        const dayOff = Math.ceil((t - today) / DAY) + Math.floor(between(1, 9));
        let ts = at(dayOff, Math.floor(between(9, 17)), rand() < 0.5 ? 0 : 30);
        while (localWeekday(ts) === 0 || (unit === "Zona Sul" && localWeekday(ts) === 1)) ts += DAY;
        apptAt = ts;
        const team = pick([ME_ID, "u_bruna"]);
        const d = new Date(ts - TZ_OFFSET);
        const dia = `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
        addMessage(
          conv,
          userAuthor(team),
          t,
          fillText(pick(TEAM_CONFIRM)).replace("{dia}", dia).replace("{h}", localHm(ts)),
        );
        addMessage(
          conv,
          { type: "contact" },
          Math.min(now - MIN, t + between(2, 30) * MIN),
          pick(CONTACT_THANKS),
        );
        deal.assignedTo = team;
        conv.assignedTo = team;
      }
      moveDeal(c, deal, key, t, anaBy);
      reached = key;
      if (key === "pre_reservado")
        handoff(
          c,
          deal,
          t,
          rand() < 0.5 ? "Rafael" : "Equipe",
          "pedido de agendamento",
          preReserva,
        );
      if (key === "pre_reservado") {
        // a equipe costuma responder alguns minutos depois do bastão; parte fica esperando
        const ackAt = t + between(3, 40) * MIN;
        if (ackAt < now - MIN && rand() < 0.85) {
          addMessage(
            conv,
            userAuthor(pick([ME_ID, "u_bruna"])),
            ackAt,
            `Oi, ${fn}! Já vi o seu pedido. Vou conferir a agenda e te confirmo em seguida.`,
          );
        }
      }
      if (key === "confirmado" && deal.handoff) deal.handoff = { ...deal.handoff, active: false };
    }
    const pro =
      proc.name.includes("Drenagem") || proc.name.includes("Limpeza") ? "u_bruna" : "u_helena";
    const locId = unit === "Centro" ? "loc_centro" : "loc_sul";
    if (reached === "confirmado" && apptAt) {
      if (apptAt < now - 2 * HOUR) {
        const showed = rand() < 0.8;
        addAppointment(c, deal, apptAt, proc, showed ? "realizado" : "nao_compareceu", locId, pro);
        moveDeal(
          c,
          deal,
          showed ? "pos_atendimento" : "no_show",
          apptAt + (showed ? 3 : 1.5) * HOUR,
          meBy,
        );
        if (showed) deal.value = proc.value;
      } else {
        addAppointment(
          c,
          deal,
          apptAt,
          proc,
          rand() < 0.85 ? "confirmado" : "pre_reservado",
          locId,
          pro,
        );
      }
    } else if (reached === "pre_reservado" && rand() < 0.5) {
      const dayOff = Math.max(1, Math.ceil((t - today) / DAY) + 2);
      let ts = at(dayOff, Math.floor(between(9, 17)), 0);
      while (localWeekday(ts) === 0) ts += DAY;
      if (ts > now) addAppointment(c, deal, ts, proc, "pre_reservado", locId, pro);
    }
    if (
      ["novo", "informado", "qualificado"].includes(reached) &&
      now - t > 12 * DAY &&
      rand() < 0.7
    ) {
      moveDeal(c, deal, "inativo", t + 10 * DAY, anaBy);
      reached = "inativo";
    }
    const st = ana.stages.find((s) => s.id === deal.stageId) as DbStage;
    if (deal.value === null && st.order >= 2 && st.order <= 4) deal.value = proc.value;
    setAi(c, deal, t, rand() < 0.3 ? "quente" : rand() < 0.6 ? "morno" : "frio", unit, preReserva);
    if (st.kind !== "open" && now - new Date(conv.lastMessageAt).getTime() > 7 * DAY)
      conv.status = "resolvida";
    {
      // quem só agradeceu depois da confirmação teve a conversa encerrada pela equipe
      const last = db.messages.filter((m) => m.conversationId === conv.id).at(-1);
      if (
        last?.direction === "in" &&
        CONTACT_THANKS.includes(last.text ?? "") &&
        now - new Date(last.sentAt).getTime() > 6 * HOUR
      )
        conv.status = "resolvida";
    }
    if (deal.handoff?.active && rand() < 0.6) {
      const who = deal.handoff.to === "Rafael" ? ME_ID : pick([ME_ID, "u_bruna", null]);
      conv.assignedTo = who;
      deal.assignedTo = who;
    }
    // quem acabou de chegar fica com mensagem não lida
    if (now - new Date(conv.lastMessageAt).getTime() < 3 * HOUR) {
      const last = db.messages.filter((m) => m.conversationId === conv.id).at(-1);
      if (last?.direction === "in") conv.unread = 1;
    }
  }

  /* Ana conduz: card no pipeline da Ana, etapa aberta, sem handoff e sem humano na conversa */
  for (const conv of db.conversations) {
    const deal = db.deals.find((d) => d.conversationId === conv.id);
    const st = deal ? ana.stages.find((s) => s.id === deal.stageId) : undefined;
    const human = db.messages.some(
      (m) =>
        m.conversationId === conv.id &&
        (m.author.type === "user" || m.author.type === "team_phone"),
    );
    conv.aiHandling = Boolean(deal && st && st.kind === "open" && !deal.handoff?.active && !human);
  }

  /* Agendamentos avulsos para a semana ficar cheia */
  const extra: [number, number, number, number, string, string][] = [
    [0, 9, 0, 0, "loc_centro", "u_bruna"],
    [0, 11, 0, 4, "loc_centro", "u_helena"],
    [0, 16, 30, 5, "loc_centro", "u_helena"],
    [1, 9, 30, 2, "loc_centro", "u_helena"],
    [1, 14, 0, 6, "loc_sul", "u_bruna"],
    [1, 16, 0, 1, "loc_centro", "u_helena"],
    [2, 10, 0, 3, "loc_sul", "u_helena"],
    [2, 15, 0, 0, "loc_centro", "u_bruna"],
    [3, 11, 30, 5, "loc_centro", "u_helena"],
    [3, 13, 0, 7, "loc_centro", "u_helena"],
    [4, 9, 0, 4, "loc_sul", "u_bruna"],
    [4, 10, 30, 1, "loc_centro", "u_helena"],
    [-1, 10, 0, 2, "loc_centro", "u_helena"],
    [-1, 15, 0, 6, "loc_centro", "u_bruna"],
    [-2, 11, 0, 3, "loc_sul", "u_helena"],
    [-3, 9, 30, 0, "loc_centro", "u_bruna"],
    [-4, 14, 0, 1, "loc_centro", "u_helena"],
  ];
  const pool = db.contacts
    .filter((c) => !db.appointments.some((a) => a.contactId === c.id))
    .slice(13);
  extra.forEach(([off, h, m, p, loc, pro], i) => {
    const c = pool[i % pool.length] as DbContact;
    let ts = at(off, h, m);
    if (localWeekday(ts) === 0) ts += off < 0 ? -DAY : DAY;
    const deal = db.deals.find((d) => d.contactId === c.id) ?? null;
    const past = ts < now;
    let status: DbAppointment["status"] = i % 3 === 0 ? "pre_reservado" : "confirmado";
    if (past) status = i % 5 === 0 ? "nao_compareceu" : i % 7 === 0 ? "cancelado" : "realizado";
    addAppointment(c, deal, ts, PROCEDURES[p] as Proc, status, loc, pro);
  });

  /* Um agendamento que não chegou ao Google, para a tela mostrar o motivo */
  const failed = db.appointments.find(
    (a) =>
      a.professionalId === "u_helena" && a.status === "confirmado" && a.startsAt > iso(now + DAY),
  );
  if (failed)
    failed.sync = {
      status: "erro",
      error: "o calendário escolhido não existe mais no Google",
    };

  /* Blocos do Google da Dra. Helena (cinza, só leitura) */
  const blocks: [number, number, number, string][] = [
    [0, 12, 1, "Almoço com fornecedor"],
    [1, 18, 1, "Aula de pós-graduação"],
    [2, 12, 1.5, "Consulta pessoal"],
    [3, 17, 1, "Reunião do conselho"],
    [-1, 12, 1, "Almoço"],
  ];
  for (const [off, h, dur, title] of blocks) {
    let s = at(off, h);
    if (localWeekday(s) === 0) s += off < 0 ? -DAY : DAY;
    db.googleBlocks.push({
      id: id("gb"),
      orgId: ORG_ID,
      professionalId: "u_helena",
      start: iso(s),
      end: iso(s + dur * HOUR),
      title,
    });
  }

  /* Contatos sem conversa (cadastro manual) */
  for (const [n, o] of [
    ["Sérgio Antunes", "Indicação"],
    ["Marta Coelho", "Site"],
  ] as const) {
    const c = addContact(n, now - between(5, 20) * DAY, o, ["Centro"]);
    c.notes = "Cadastrado no balcão.";
  }

  db.messages.sort((a, b) => a.sentAt.localeCompare(b.sentAt));
  db.timeline.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  return db;
}
