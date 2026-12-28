/** Converte as linhas do banco mock nas formas devolvidas pela API (ver CONTRATOS.md). */
import { type PlanLimits, resolveLimits } from "@nexo/shared";
import type { Appointment } from "../features/agenda/types.ts";
import type { Agent } from "../features/agents/types.ts";
import type { Connection } from "../features/connections/types.ts";
import type { ContactDetail, ContactSummary, TimelineEvent } from "../features/contacts/types.ts";
import type { ConversationSummary, Message } from "../features/conversations/types.ts";
import type { Deal } from "../features/deals/types.ts";
import type { Member } from "../features/members/types.ts";
import type { Pipeline } from "../features/pipelines/types.ts";
import type { OrgSummary } from "../features/superadmin/types.ts";
import type {
  Db,
  DbAppointment,
  DbContact,
  DbConversation,
  DbDeal,
  DbMessage,
  DbOrg,
  DbPipeline,
} from "./db-types.ts";
import { audioDataUrl, imageDataUrl, pdfDataUrl } from "./media.ts";
import { MIN } from "./seed.ts";

export function limitsOf(org: DbOrg): PlanLimits {
  return resolveLimits(org.plan, org.limitOverrides);
}

export function userName(db: Db, id: string | null): string {
  if (!id) return "";
  return db.users.find((u) => u.id === id)?.name ?? "";
}
export function userRef(db: Db, id: string | null): { id: string; name: string } | null {
  return id ? { id, name: userName(db, id) } : null;
}

/** Pipelines ativos que passam do limite do plano: os mais novos ficam só leitura. */
export function readOnlyPipelineIds(db: Db, org: DbOrg): Set<string> {
  const limit = limitsOf(org).pipelines;
  const active = db.pipelines
    .filter((p) => p.orgId === org.id && !p.archivedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (limit === null || active.length <= limit) return new Set();
  return new Set(active.slice(limit).map((p) => p.id));
}

export function readOnlyConnectionIds(db: Db, org: DbOrg): Set<string> {
  const limit = limitsOf(org).whatsappConnections;
  const all = db.connections
    .filter((c) => c.orgId === org.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return new Set(all.slice(limit).map((c) => c.id));
}

export function toPipeline(db: Db, org: DbOrg, p: DbPipeline): Pipeline {
  const agents = db.agents.filter((a) => a.orgId === org.id && a.pipelineId === p.id);
  const mapped = new Set(agents.flatMap((a) => Object.values(a.stageMap)));
  return {
    id: p.id,
    name: p.name,
    isDefault: p.isDefault,
    autoCreateDeals: p.autoCreateDeals,
    archivedAt: p.archivedAt,
    readOnly: readOnlyPipelineIds(db, org).has(p.id),
    usedByAgent: agents.length > 0,
    dealCount: db.deals.filter((d) => d.pipelineId === p.id).length,
    stages: [...p.stages]
      .sort((a, b) => a.order - b.order)
      .map((s) => ({ ...s, usedByAgent: mapped.has(s.key) })),
  };
}

export function toConnection(db: Db, org: DbOrg, c: Db["connections"][number]): Connection {
  return {
    id: c.id,
    instanceName: c.instanceName,
    provider: c.provider,
    phone: c.phone,
    profileName: c.profileName,
    status: c.status,
    lastEventAt: c.lastEventAt,
    readOnly: readOnlyConnectionIds(db, org).has(c.id),
  };
}

export function toMember(db: Db, m: Db["members"][number]): Member {
  const u = db.users.find((x) => x.id === m.userId);
  return {
    id: m.id,
    userId: m.userId,
    name: u?.name ?? "",
    email: u?.email ?? "",
    role: m.role,
    active: m.active,
    createdAt: m.createdAt,
  };
}

function mediaUrl(m: DbMessage): string | null {
  if (!m.media) return null;
  if (m.media.url) return m.media.url;
  if (m.type === "image") return imageDataUrl();
  if (m.type === "audio") return audioDataUrl();
  if (m.type === "document") return pdfDataUrl();
  return null;
}

export function toMessage(m: DbMessage): Message {
  return {
    id: m.id,
    conversationId: m.conversationId,
    direction: m.direction,
    author: m.author,
    type: m.type,
    text: m.text,
    media: m.media ? { ...m.media, url: mediaUrl(m) } : null,
    status: m.status,
    error: m.error,
    sentAt: m.sentAt,
  };
}

function messagesOf(db: Db, conversationId: string): DbMessage[] {
  return db.messages.filter((m) => m.conversationId === conversationId);
}

export function dealOfConversation(db: Db, conv: DbConversation): DbDeal | undefined {
  return (
    db.deals.find((d) => d.conversationId === conv.id) ??
    db.deals.find((d) => d.contactId === conv.contactId)
  );
}

export function agentPipelineIds(db: Db, orgId: string): Set<string> {
  return new Set(db.agents.filter((a) => a.orgId === orgId && a.active).map((a) => a.pipelineId));
}

/** Contato falou por último há mais de 15 min e espera um humano (definição da Task 30). */
export function awaitingSince(db: Db, conv: DbConversation, now = Date.now()): string | null {
  if (conv.status !== "aberta") return null;
  const msgs = messagesOf(db, conv.id);
  const last = msgs.at(-1);
  if (last?.direction !== "in") return null;
  let firstIn = last;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i] as DbMessage;
    if (m.direction !== "in") break;
    firstIn = m;
  }
  if (now - new Date(last.sentAt).getTime() < 15 * MIN) return null;
  const deal = dealOfConversation(db, conv);
  const inAgentPipeline = deal ? agentPipelineIds(db, conv.orgId).has(deal.pipelineId) : false;
  const hadHuman = msgs.some((m) => m.author.type === "user");
  if (deal?.handoff?.active || !inAgentPipeline || hadHuman) return firstIn.sentAt;
  return null;
}

function dealRef(db: Db, deal: DbDeal | undefined) {
  if (!deal) return null;
  const p = db.pipelines.find((x) => x.id === deal.pipelineId);
  const s = p?.stages.find((x) => x.id === deal.stageId);
  return {
    id: deal.id,
    pipelineId: deal.pipelineId,
    stageId: deal.stageId,
    stageName: s?.name ?? "",
    stageColor: s?.color ?? "#2F6FB0",
  };
}

export function toConversationSummary(db: Db, conv: DbConversation): ConversationSummary {
  const contact = db.contacts.find((c) => c.id === conv.contactId) as DbContact;
  const msgs = messagesOf(db, conv.id);
  const last = msgs.at(-1);
  const deal = dealOfConversation(db, conv);
  return {
    id: conv.id,
    contact: { id: contact.id, name: contact.name, phone: contact.phone, avatarUrl: null },
    status: conv.status,
    assignedTo: userRef(db, conv.assignedTo),
    unread: conv.unread,
    lastMessageAt: conv.lastMessageAt,
    lastMessage: last
      ? {
          text:
            last.text ??
            (last.type === "image"
              ? "Imagem"
              : last.type === "audio"
                ? "Áudio"
                : last.type === "document"
                  ? (last.media?.fileName ?? "Documento")
                  : "Mídia"),
          type: last.type,
          author: last.author,
        }
      : null,
    aiHandling: conv.aiHandling,
    aiPaused: conv.aiPaused ?? false,
    agentLinked: db.agents.some((a) => a.orgId === conv.orgId && agentReady(a)),
    aiNotice: conv.aiNotice ?? null,
    handoff: deal?.handoff ?? null,
    awaitingSince: awaitingSince(db, conv),
    deal: dealRef(db, deal),
  };
}

export function toAppointment(db: Db, a: DbAppointment): Appointment {
  const c = db.contacts.find((x) => x.id === a.contactId);
  const loc = db.locations.find((l) => l.id === a.locationId);
  const start = new Date(a.startsAt).getTime();
  return {
    id: a.id,
    contact: { id: a.contactId, name: c?.name ?? "", phone: c?.phone ?? "" },
    dealId: a.dealId,
    professional: { id: a.professionalId, name: userName(db, a.professionalId) },
    location: { id: a.locationId, name: loc?.name ?? "" },
    startsAt: a.startsAt,
    endsAt: new Date(start + a.durationMin * MIN).toISOString(),
    durationMin: a.durationMin,
    subject: a.subject,
    notes: a.notes,
    status: a.status,
    sync: a.sync,
  };
}

export function toDeal(db: Db, d: DbDeal): Deal {
  const c = db.contacts.find((x) => x.id === d.contactId) as DbContact;
  const conv = d.conversationId
    ? db.conversations.find((x) => x.id === d.conversationId)
    : undefined;
  const now = Date.now();
  const next = db.appointments
    .filter(
      (a) =>
        a.contactId === d.contactId &&
        new Date(a.startsAt).getTime() > now &&
        a.status !== "cancelado",
    )
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  return {
    id: d.id,
    pipelineId: d.pipelineId,
    stageId: d.stageId,
    title: d.title,
    value: d.value,
    contact: { id: c.id, name: c.name, phone: c.phone, origin: c.origin },
    conversationId: d.conversationId,
    assignedTo: userRef(db, d.assignedTo),
    tags: d.tags,
    fields: d.fields,
    origin: d.origin,
    aiHandling: conv?.aiHandling ?? false,
    handoff: d.handoff,
    enteredStageAt: d.enteredStageAt,
    lastInteractionAt: conv?.lastMessageAt ?? null,
    nextAppointment: next ? { id: next.id, startsAt: next.startsAt, status: next.status } : null,
    unread: conv?.unread ?? 0,
    createdAt: d.createdAt,
  };
}

export function mainDeal(db: Db, contactId: string): DbDeal | undefined {
  return db.deals
    .filter((d) => d.contactId === contactId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

export function toContactSummary(db: Db, c: DbContact): ContactSummary {
  const deal = mainDeal(db, c.id);
  const p = deal ? db.pipelines.find((x) => x.id === deal.pipelineId) : undefined;
  const s = p?.stages.find((x) => x.id === deal?.stageId);
  const conv = db.conversations.find((x) => x.contactId === c.id);
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    email: c.email,
    origin: c.origin,
    tags: c.tags,
    avatarUrl: null,
    createdAt: c.createdAt,
    lastMessageAt: conv?.lastMessageAt ?? null,
    deal:
      deal && p && s
        ? {
            id: deal.id,
            pipelineId: p.id,
            pipelineName: p.name,
            stageId: s.id,
            stageName: s.name,
            stageColor: s.color,
          }
        : null,
  };
}

export function toContactDetail(db: Db, c: DbContact): ContactDetail {
  const conv = db.conversations.find((x) => x.contactId === c.id);
  const last = conv ? messagesOf(db, conv.id).at(-1) : undefined;
  return {
    ...toContactSummary(db, c),
    notes: c.notes,
    optIn: c.optIn,
    fields: c.fields,
    ai: c.ai,
    conversation: conv
      ? {
          id: conv.id,
          status: conv.status,
          assignedTo: userRef(db, conv.assignedTo),
          lastMessageAt: conv.lastMessageAt,
          lastMessageText: last?.text ?? null,
        }
      : null,
    appointments: db.appointments
      .filter((a) => a.contactId === c.id)
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
      .map((a) => toAppointment(db, a)),
  };
}

/** Linha do tempo: eventos gravados + mensagens agrupadas por dia. Mais novos primeiro. */
export function timelineOf(db: Db, c: DbContact): TimelineEvent[] {
  const events: TimelineEvent[] = db.timeline
    .filter((t) => t.contactId === c.id)
    .map(({ orgId: _o, contactId: _c, dealId: _d, ...ev }) => ev as TimelineEvent);
  const conv = db.conversations.find((x) => x.contactId === c.id);
  if (conv) {
    const byDay = new Map<string, DbMessage[]>();
    for (const m of messagesOf(db, conv.id)) {
      const k = new Date(new Date(m.sentAt).getTime() - 3 * 60 * MIN).toISOString().slice(0, 10);
      const list = byDay.get(k) ?? [];
      list.push(m);
      byDay.set(k, list);
    }
    for (const [k, list] of byDay) {
      const first = list[0] as DbMessage;
      const last = list.at(-1) as DbMessage;
      const counts = new Map<string, number>();
      for (const m of list) {
        const n =
          m.author.type === "contact"
            ? (c.name.split(" ")[0] ?? c.name)
            : m.author.type === "team_phone"
              ? "Celular da clínica"
              : m.author.name;
        counts.set(n, (counts.get(n) ?? 0) + 1);
      }
      events.push({
        id: `tlm_${conv.id}_${k}`,
        type: "mensagem",
        occurredAt: last.sentAt,
        author: last.author.type === "team_phone" ? { type: "system" } : last.author,
        data: {
          conversationId: conv.id,
          count: list.length,
          firstAt: first.sentAt,
          lastAt: last.sentAt,
          byAuthor: [...counts].map(([name, count]) => ({ name, count })),
          lastText: last.text,
        },
      });
    }
  }
  return events.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

/** Agente ligado ao n8n: ativo, com endereço e segredo. */
export const agentReady = (a: Db["agents"][number]) =>
  a.active && Boolean(a.webhookUrl) && Boolean(a.webhookSecretSet);

export function toAgent(db: Db, a: Db["agents"][number], withWebhookUrl = false): Agent {
  const p = db.pipelines.find((x) => x.id === a.pipelineId);
  return {
    id: a.id,
    name: a.name,
    pipeline: { id: a.pipelineId, name: p?.name ?? "" },
    stageMap: a.stageMap,
    fieldMap: a.fieldMap,
    active: a.active,
    lastEventAt: a.lastEventAt,
    lastError: a.lastError,
    webhook: {
      url: withWebhookUrl ? (a.webhookUrl ?? null) : null,
      secretSet: Boolean(a.webhookSecretSet),
      ready: agentReady(a),
    },
    keys: db.apiKeys
      .filter((k) => k.agentId === a.id)
      .map(({ agentId: _a, ...k }) => k)
      .sort((x, y) => y.createdAt.localeCompare(x.createdAt)),
  };
}

export function toOrgSummary(db: Db, org: DbOrg): OrgSummary {
  const conns = db.connections.filter((c) => c.orgId === org.id);
  const rank = { disconnected: 0, connecting: 1, connected: 2 } as const;
  const worst = [...conns].sort((a, b) => rank[a.status] - rank[b.status])[0];
  const withPhone = conns.find((c) => c.phone);
  const events = db.webhookEvents.filter((e) => e.orgId === org.id);
  const lastEvent = [
    ...conns.map((c) => c.lastEventAt),
    ...db.agents.filter((a) => a.orgId === org.id).map((a) => a.lastEventAt),
  ]
    .filter((x): x is string => Boolean(x))
    .sort()
    .at(-1);
  const dayAgo = Date.now() - 24 * 60 * MIN;
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    plan: org.plan,
    timezone: org.timezone,
    createdAt: org.createdAt,
    membersCount: db.members.filter((m) => m.orgId === org.id && m.active).length,
    connectionStatus: worst?.status ?? null,
    connectionPhone: withPhone?.phone ?? null,
    lastEventAt: lastEvent ?? null,
    errorsLast24h: events.filter((e) => e.error && new Date(e.receivedAt).getTime() > dayAgo)
      .length,
  };
}
