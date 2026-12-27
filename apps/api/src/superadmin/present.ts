import * as schema from "@nexo/db";
import { type Plan, type PlanLimits, resolveLimits } from "@nexo/shared";
import { and, asc, count, desc, eq, inArray, isNull, max, sql } from "drizzle-orm";
import { presentAgents } from "../agents/present.ts";
import { presentConnections } from "../routes/org/connections.ts";
import { listMembers } from "../routes/org/members.ts";

type OrgRow = typeof schema.organization.$inferSelect;
type ConnectionStatus = (typeof schema.whatsappConnections.$inferSelect)["status"];

export function orgLimits(org: OrgRow): PlanLimits {
  return resolveLimits(org.plan as Plan, org.limitOverrides as Partial<PlanLimits> | null);
}

/** Pior estado entre as conexões: uma caída pesa mais que uma conectando, que pesa mais que conectada. */
const SEVERITY: Record<ConnectionStatus, number> = { connected: 0, connecting: 1, disconnected: 2 };

/** `OrgSummary[]` do contrato (lista do superadmin), em ordem de nome. */
export async function orgSummaries(db: schema.Db, ids?: string[]) {
  const orgs = await db
    .select()
    .from(schema.organization)
    .where(ids ? inArray(schema.organization.id, ids) : undefined)
    .orderBy(asc(schema.organization.name));
  if (orgs.length === 0) return [];
  const orgIds = orgs.map((o) => o.id);

  const members = await db
    .select({ organizationId: schema.member.organizationId, n: count() })
    .from(schema.member)
    .where(and(inArray(schema.member.organizationId, orgIds), eq(schema.member.active, true)))
    .groupBy(schema.member.organizationId);
  const { connections, events } = await schema.withSuperadmin(db, async (tx) => ({
    connections: await tx
      .select()
      .from(schema.whatsappConnections)
      .where(inArray(schema.whatsappConnections.organizationId, orgIds))
      .orderBy(asc(schema.whatsappConnections.createdAt)),
    events: await tx
      .select({
        organizationId: schema.webhookEvents.organizationId,
        lastEventAt: max(schema.webhookEvents.receivedAt),
        errors: sql<number>`count(*) filter (where ${schema.webhookEvents.error} is not null and ${schema.webhookEvents.receivedAt} > now() - interval '24 hours')::int`,
      })
      .from(schema.webhookEvents)
      .where(inArray(schema.webhookEvents.organizationId, orgIds))
      .groupBy(schema.webhookEvents.organizationId),
  }));

  return orgs.map((o) => {
    const conns = connections.filter((c) => c.organizationId === o.id);
    const worst = conns.reduce<ConnectionStatus | null>(
      (acc, c) => (acc === null || SEVERITY[c.status] > SEVERITY[acc] ? c.status : acc),
      null,
    );
    const ev = events.find((e) => e.organizationId === o.id);
    return {
      id: o.id,
      name: o.name,
      slug: o.slug,
      plan: o.plan as Plan,
      timezone: o.timezone,
      createdAt: o.createdAt,
      membersCount: members.find((m) => m.organizationId === o.id)?.n ?? 0,
      connectionStatus: worst,
      connectionPhone: conns.find((c) => c.phone)?.phone ?? null,
      lastEventAt: ev?.lastEventAt ?? null,
      errorsLast24h: ev?.errors ?? 0,
    };
  });
}

/** `OrgDetail` do contrato: o resumo mais limites, conexões, pessoas, agentes e funis ativos. */
export async function orgDetail(db: schema.Db, id: string) {
  const [summary] = await orgSummaries(db, [id]);
  const [org] = await db.select().from(schema.organization).where(eq(schema.organization.id, id));
  if (!summary || !org) return null;
  const limits = orgLimits(org);
  const members = await listMembers(db, id);
  const rest = await schema.withSuperadmin(db, async (tx) => {
    const connections = await tx
      .select()
      .from(schema.whatsappConnections)
      .where(eq(schema.whatsappConnections.organizationId, id));
    const agents = await presentAgents(tx, id, { withWebhookUrl: true });
    const pipelines = await tx
      .select({ id: schema.pipelines.id, name: schema.pipelines.name })
      .from(schema.pipelines)
      .where(and(eq(schema.pipelines.organizationId, id), isNull(schema.pipelines.archivedAt)))
      .orderBy(desc(schema.pipelines.isDefault), asc(schema.pipelines.createdAt));
    const stages = pipelines.length
      ? await tx
          .select({
            pipelineId: schema.stages.pipelineId,
            key: schema.stages.key,
            name: schema.stages.name,
          })
          .from(schema.stages)
          .where(
            inArray(
              schema.stages.pipelineId,
              pipelines.map((p) => p.id),
            ),
          )
          .orderBy(asc(schema.stages.order))
      : [];
    return { connections, agents, pipelines, stages };
  });
  return {
    ...summary,
    limits,
    limitOverrides: (org.limitOverrides as Partial<PlanLimits> | null) ?? {},
    connections: presentConnections(rest.connections, limits.whatsappConnections),
    members,
    agents: rest.agents,
    pipelines: rest.pipelines.map((p) => ({
      ...p,
      stages: rest.stages
        .filter((s) => s.pipelineId === p.id)
        .map(({ key, name }) => ({ key, name })),
    })),
  };
}
