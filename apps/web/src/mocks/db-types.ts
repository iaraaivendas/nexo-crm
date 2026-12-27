import type { Plan, PlanLimits } from "@nexo/shared";
import type { AppointmentStatus, Location, SyncStatus } from "../features/agenda/types.ts";
import type { MemberRole, PlatformRole } from "../features/auth/types.ts";
import type { ConnectionProvider, ConnectionStatus } from "../features/connections/types.ts";
import type { ContactAiFields, TimelineEvent } from "../features/contacts/types.ts";
import type {
  AgentNotice,
  Handoff,
  MessageAuthor,
  MessageMedia,
  MessageStatus,
  MessageType,
} from "../features/conversations/types.ts";
import type { DealFields } from "../features/deals/types.ts";
import type { StageKind } from "../features/pipelines/types.ts";

export interface DbUser {
  id: string;
  name: string;
  email: string;
  password: string;
  role: PlatformRole;
  /** App autenticador ligado (no mock, o código certo é sempre `123456`). */
  twoFactorEnabled?: boolean;
}
export interface DbOrg {
  id: string;
  name: string;
  slug: string;
  plan: Plan;
  timezone: string;
  logoUrl: string | null;
  limitOverrides: Partial<PlanLimits>;
  createdAt: string;
}
export interface DbMember {
  id: string;
  orgId: string;
  userId: string;
  role: MemberRole;
  active: boolean;
  createdAt: string;
}
export interface DbInvitation {
  id: string;
  orgId: string;
  email: string;
  role: MemberRole;
  status: "pending" | "accepted" | "rejected" | "canceled";
  expiresAt: string;
  createdAt: string;
}
export interface DbConnection {
  id: string;
  orgId: string;
  instanceName: string;
  provider: ConnectionProvider;
  phone: string | null;
  profileName: string | null;
  status: ConnectionStatus;
  lastEventAt: string | null;
  createdAt: string;
}
export interface DbContact {
  id: string;
  orgId: string;
  name: string;
  phone: string;
  email: string | null;
  origin: string | null;
  tags: string[];
  notes: string | null;
  optIn: boolean | null;
  fields: Record<string, unknown>;
  ai: ContactAiFields | null;
  createdAt: string;
}
export interface DbConversation {
  id: string;
  orgId: string;
  contactId: string;
  connectionId: string;
  status: "aberta" | "resolvida";
  assignedTo: string | null;
  unread: number;
  lastMessageAt: string;
  aiHandling: boolean;
  /** alguém assumiu a conversa: a Ana fica pausada até devolverem */
  aiPaused?: boolean;
  /** último aviso ao n8n (Assumir/Devolver) */
  aiNotice?: AgentNotice | null;
}
export interface DbMessage {
  id: string;
  orgId: string;
  conversationId: string;
  direction: "in" | "out";
  author: MessageAuthor;
  type: MessageType;
  text: string | null;
  media: MessageMedia | null;
  status: MessageStatus | null;
  error: string | null;
  sentAt: string;
}
export interface DbStage {
  id: string;
  name: string;
  key: string;
  color: string;
  order: number;
  kind: StageKind;
  isInitial: boolean;
}
export interface DbPipeline {
  id: string;
  orgId: string;
  name: string;
  isDefault: boolean;
  autoCreateDeals: boolean;
  archivedAt: string | null;
  createdAt: string;
  stages: DbStage[];
}
export interface DbDeal {
  id: string;
  orgId: string;
  pipelineId: string;
  stageId: string;
  contactId: string;
  conversationId: string | null;
  title: string;
  value: number | null;
  assignedTo: string | null;
  tags: string[];
  fields: DealFields;
  origin: "manual" | "auto" | "agent";
  handoff: Handoff | null;
  enteredStageAt: string;
  createdAt: string;
}
export type DbTimeline = TimelineEvent & {
  orgId: string;
  contactId: string;
  dealId: string | null;
};
export interface DbAppointment {
  id: string;
  orgId: string;
  contactId: string;
  dealId: string | null;
  professionalId: string;
  locationId: string;
  startsAt: string;
  durationMin: number;
  subject: string;
  notes: string | null;
  status: AppointmentStatus;
  sync: { status: SyncStatus; error: string | null } | null;
}
export type DbLocation = Location & { orgId: string };
export interface DbAgent {
  id: string;
  orgId: string;
  name: string;
  pipelineId: string;
  stageMap: Record<string, string>;
  fieldMap: Record<string, string>;
  active: boolean;
  lastEventAt: string | null;
  lastError: string | null;
  /** Webhook do n8n (só https); o segredo, no mock, é só "existe ou não" */
  webhookUrl?: string | null;
  webhookSecretSet?: boolean;
}
export interface DbApiKey {
  id: string;
  agentId: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}
export interface DbGoogleLink {
  userId: string;
  email: string;
  calendarId: string;
  calendarName: string;
  lastSyncAt: string | null;
  lastError: string | null;
}
export interface DbGoogleBlock {
  id: string;
  orgId: string;
  professionalId: string;
  start: string;
  end: string;
  title: string;
}
export interface DbWebhookEvent {
  id: string;
  orgId: string | null;
  source: "evolution" | "agent_api" | "uazapi";
  event: string;
  origin: string;
  receivedAt: string;
  processedAt: string | null;
  error: string | null;
}

export interface Db {
  users: DbUser[];
  orgs: DbOrg[];
  members: DbMember[];
  invitations: DbInvitation[];
  connections: DbConnection[];
  contacts: DbContact[];
  conversations: DbConversation[];
  messages: DbMessage[];
  pipelines: DbPipeline[];
  deals: DbDeal[];
  timeline: DbTimeline[];
  appointments: DbAppointment[];
  locations: DbLocation[];
  agents: DbAgent[];
  apiKeys: DbApiKey[];
  googleLinks: DbGoogleLink[];
  googleBlocks: DbGoogleBlock[];
  webhookEvents: DbWebhookEvent[];
}
