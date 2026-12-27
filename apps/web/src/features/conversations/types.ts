export type MessageType =
  | "text"
  | "image"
  | "audio"
  | "video"
  | "document"
  | "sticker"
  | "location"
  | "contact"
  | "other";

export type MessageStatus = "enviando" | "enviada" | "entregue" | "lida" | "falhou";

/** Autor da mensagem. Na API corresponde a `contact | user:<id> | agent:<id> | team_phone`. */
export type MessageAuthor =
  | { type: "contact" }
  | { type: "user"; id: string; name: string }
  | { type: "agent"; id: string; name: string }
  | { type: "team_phone" };

export interface MessageMedia {
  /** URL assinada (15 min); `null` enquanto o download da mídia não terminou */
  url: string | null;
  mimetype: string;
  fileName: string | null;
  size: number | null;
  durationSec: number | null;
}

export interface Message {
  id: string;
  conversationId: string;
  direction: "in" | "out";
  author: MessageAuthor;
  type: MessageType;
  text: string | null;
  media: MessageMedia | null;
  /** `null` nas mensagens recebidas */
  status: MessageStatus | null;
  error: string | null;
  sentAt: string;
}

export interface Handoff {
  active: boolean;
  /** destino do bastão: "Lucas", "Dra. Alessandra", "Equipe" */
  to: string | null;
  reason: string | null;
  since: string | null;
}

/** Estado do aviso ao n8n de que a equipe assumiu ou devolveu a conversa. */
export type AgentNoticeStatus =
  | "pendente"
  | "enviando"
  | "entregue"
  | "falhou"
  | "sem_telefone"
  | "sem_ligacao";

export interface AgentNotice {
  action: "assumida" | "devolvida";
  /** `entregue` só quando o n8n confirmou que gravou */
  status: AgentNoticeStatus;
  attempts: number;
  /** motivo da última falha, sem endereço nem segredo */
  error: string | null;
}

export type ConversationFilter =
  | "todas"
  | "minhas"
  | "nao_atribuidas"
  | "resolvidas"
  | "aguardando";

export interface ConversationSummary {
  id: string;
  contact: { id: string; name: string; phone: string; avatarUrl: string | null };
  status: "aberta" | "resolvida";
  assignedTo: { id: string; name: string } | null;
  unread: number;
  lastMessageAt: string;
  lastMessage: { text: string; type: MessageType; author: MessageAuthor } | null;
  /** a Ana está conduzindo: card no pipeline do agente, sem handoff, etapa aberta */
  aiHandling: boolean;
  /** alguém assumiu a conversa ("Assumir conversa"): a Ana fica pausada até devolverem */
  aiPaused: boolean;
  /** há agente ligado ao n8n: Assumir aparece mesmo sem o Nexo saber que a Ana conduz */
  agentLinked: boolean;
  /** último aviso ao n8n desta conversa */
  aiNotice: AgentNotice | null;
  handoff: Handoff | null;
  /** contato falou por último e espera um humano desde este instante */
  awaitingSince: string | null;
  deal: {
    id: string;
    pipelineId: string;
    stageId: string;
    stageName: string;
    stageColor: string;
  } | null;
}

/** `GET /api/org/conversations/:id` */
export interface ConversationDetail extends ConversationSummary {
  /** nulo quando o número da conversa foi removido */
  connection: { id: string; status: "connected" | "disconnected" | "connecting" } | null;
}

/** `GET /api/org/conversations/counts` */
export interface ConversationCounts {
  todas: number;
  minhas: number;
  nao_atribuidas: number;
  resolvidas: number;
  aguardando: number;
  /** conversas abertas com mensagem não lida (badge da navegação) */
  unread: number;
}

/** `GET /api/org/conversations/:id/messages?before` */
export interface MessagePage {
  /** em ordem cronológica crescente */
  items: Message[];
  /** passe em `before` para buscar as anteriores; `null` quando não há mais */
  nextBefore: string | null;
}

/** `PATCH /api/org/conversations/:id` */
export interface ConversationPatch {
  assignedTo?: string | null;
  status?: "aberta" | "resolvida";
}
