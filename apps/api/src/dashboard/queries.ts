import type { Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import { and, asc, eq, gte, inArray, lt, type SQL, sql } from "drizzle-orm";
import { presentAppointments } from "../agenda/present.ts";
import { AWAITING_MINUTES } from "../inbox/conversations.ts";

export interface Range {
  from: Date;
  to: Date;
}

export interface Metric {
  value: number | null;
  previous: number | null;
  delta: number | null;
}

/** `delta` = (valor − anterior) ÷ anterior; sem anterior (ou zero), null. */
export function metric(value: number | null, previous: number | null): Metric {
  const delta =
    value !== null && previous !== null && previous !== 0 ? (value - previous) / previous : null;
  return { value, previous, delta };
}

async function rows<T>(tx: Tx, query: SQL): Promise<T[]> {
  const result = await tx.execute(query);
  return result.rows as T[];
}
async function one<T>(tx: Tx, query: SQL): Promise<T> {
  const [row] = await rows<T>(tx, query);
  if (!row) throw new Error("consulta do painel sem linha");
  return row;
}

export async function newContacts(tx: Tx, r: Range): Promise<number> {
  const row = await one<{ n: number }>(
    tx,
    sql`select count(*)::int as n from contacts where created_at >= ${r.from} and created_at < ${r.to}`,
  );
  return row.n;
}

/** Retrato de agora: conversas abertas e quantas estão sem responsável. */
export async function openConversations(tx: Tx) {
  return one<{ open: number; unassigned: number }>(
    tx,
    sql`select count(*)::int as open,
          count(*) filter (where assigned_to is null)::int as unassigned
        from conversations where status = 'aberta'`,
  );
}

/** Mesmo critério da aba "Aguardando" da Caixa: contato falou por último há mais de 15 min e a IA não conduz. */
const awaitingWhere = sql`c.status = 'aberta' and c.awaiting_since is not null and not c.ai_handling
  and c.awaiting_since <= now() - make_interval(mins => ${AWAITING_MINUTES})`;

export async function awaitingHuman(tx: Tx, limit = 20) {
  const count = await one<{ n: number }>(
    tx,
    sql`select count(*)::int as n from conversations c where ${awaitingWhere}`,
  );
  const list = await rows<{
    conversation_id: string;
    contact_id: string;
    contact_name: string;
    last_text: string | null;
    waiting_since: Date;
  }>(
    tx,
    sql`select c.id as conversation_id, ct.id as contact_id, ct.name as contact_name,
          c.last_message_preview as last_text, c.awaiting_since as waiting_since
        from conversations c join contacts ct on ct.id = c.contact_id
        where ${awaitingWhere}
        order by c.awaiting_since asc, c.id asc
        limit ${limit}`,
  );
  return {
    count: count.n,
    list: list.map((r) => ({
      conversationId: r.conversation_id,
      contact: { id: r.contact_id, name: r.contact_name },
      lastMessageText: r.last_text,
      waitingSince: new Date(r.waiting_since).toISOString(),
    })),
  };
}

/** Mediana entre a 1ª mensagem do contato (no período) e a 1ª resposta, de qualquer autor. */
export async function firstResponseMedianSec(tx: Tx, r: Range): Promise<number | null> {
  const row = await one<{ median: number | null }>(
    tx,
    sql`with first_in as (
          select conversation_id, min(sent_at) as at from messages
          where direction = 'in' group by conversation_id
        )
        select percentile_cont(0.5) within group (order by extract(epoch from o.out_at - f.at))::float8 as median
        from first_in f
        cross join lateral (
          select min(m.sent_at) as out_at from messages m
          where m.conversation_id = f.conversation_id and m.direction = 'out' and m.sent_at > f.at
        ) o
        where f.at >= ${r.from} and f.at < ${r.to} and o.out_at is not null`,
  );
  return row.median === null ? null : Math.round(row.median);
}

/** Handoffs do período e mediana até a 1ª mensagem de uma pessoa (CRM ou celular da empresa). */
export async function humanAfterHandoff(tx: Tx, r: Range) {
  const row = await one<{ handoffs: number; median: number | null }>(
    tx,
    sql`select count(*)::int as handoffs,
          percentile_cont(0.5) within group (order by extract(epoch from h.reply_at - h.occurred_at))::float8 as median
        from (
          select e.occurred_at, (
            select min(m.sent_at) from messages m
            join conversations c on c.id = m.conversation_id
            where c.contact_id = e.contact_id and m.direction = 'out'
              and (m.author like 'user:%' or m.author = 'team_phone')
              and m.sent_at > e.occurred_at
          ) as reply_at
          from timeline_events e
          where e.type = 'handoff' and e.occurred_at >= ${r.from} and e.occurred_at < ${r.to}
        ) h`,
  );
  return {
    handoffs: row.handoffs,
    medianSec: row.median === null ? null : Math.round(row.median),
  };
}

const locationFilter = (locationId: string | null) =>
  locationId ? sql`and location_id = ${locationId}` : sql``;

/** Agendamentos que começam no período (cancelados fora) e comparecimento. */
export async function appointmentCounts(tx: Tx, r: Range, locationId: string | null) {
  return one<{ total: number; confirmed: number; done: number; no_show: number }>(
    tx,
    sql`select count(*) filter (where status <> 'cancelado')::int as total,
          count(*) filter (where status in ('confirmado', 'realizado'))::int as confirmed,
          count(*) filter (where status = 'realizado')::int as done,
          count(*) filter (where status = 'nao_compareceu')::int as no_show
        from appointments
        where starts_at >= ${r.from} and starts_at < ${r.to} ${locationFilter(locationId)}`,
  );
}

export const attendanceRate = (c: { done: number; no_show: number }) =>
  c.done + c.no_show === 0 ? null : c.done / (c.done + c.no_show);

/** Cards que entraram numa etapa de ganho do funil no período: soma dos valores e quantos. */
export async function wonDeals(tx: Tx, r: Range, pipelineId: string | null) {
  if (!pipelineId) return { value: 0, count: 0 };
  return one<{ value: number; count: number }>(
    tx,
    sql`with won as (
          select distinct e.deal_id from timeline_events e
          join stages s on s.id::text = e.data->>'toStageId'
          where e.type = 'etapa' and s.kind = 'won' and s.pipeline_id = ${pipelineId}
            and e.occurred_at >= ${r.from} and e.occurred_at < ${r.to}
        )
        select count(*)::int as count, coalesce(sum(d.value), 0)::float8 as value
        from won join deals d on d.id = won.deal_id`,
  );
}

/** Funil: entradas e saídas no período, cards agora, conversão e tempo médio na etapa. */
export async function funnel(tx: Tx, r: Range, pipelineId: string | null) {
  if (!pipelineId) return [];
  const stages = await rows<{
    id: string;
    key: string;
    name: string;
    color: string;
    kind: schema.StageKind;
    entered: number;
    exited: number;
    now: number;
    avg_sec: number | null;
  }>(
    tx,
    sql`with ev as (
          select e.occurred_at, e.data->>'fromStageId' as from_id, e.data->>'toStageId' as to_id,
            lag(e.occurred_at) over (partition by e.deal_id order by e.occurred_at, e.id) as prev_at
          from timeline_events e where e.type = 'etapa' and e.deal_id is not null
        ),
        in_period as (
          select * from ev where occurred_at >= ${r.from} and occurred_at < ${r.to}
        )
        select s.id, s.key, s.name, s.color, s.kind,
          (select count(*) from in_period p where p.to_id = s.id::text)::int as entered,
          (select count(*) from in_period p where p.from_id = s.id::text)::int as exited,
          (select count(*) from deals d where d.stage_id = s.id)::int as now,
          (select avg(extract(epoch from p.occurred_at - p.prev_at)) from in_period p
            where p.from_id = s.id::text and p.prev_at is not null)::float8 as avg_sec
        from stages s where s.pipeline_id = ${pipelineId}
        order by s."order", s.id`,
  );
  let previousEntered: number | null = null;
  return stages.map((s) => {
    let conversionFromPrevious: number | null = null;
    if (s.kind !== "lost") {
      if (previousEntered !== null && previousEntered > 0) {
        conversionFromPrevious = s.entered / previousEntered;
      }
      previousEntered = s.entered;
    }
    return {
      stageId: s.id,
      stageKey: s.key,
      name: s.name,
      color: s.color,
      kind: s.kind,
      entered: s.entered,
      exited: s.exited,
      now: s.now,
      conversionFromPrevious,
      avgTimeInStageSec: s.avg_sec === null ? null : Math.round(s.avg_sec),
    };
  });
}

/** Contatos novos por dia (data local do fuso da organização), com os dias sem nenhum. */
export async function leadsPerDay(tx: Tx, r: Range, timeZone: string) {
  return rows<{ date: string; count: number }>(
    tx,
    sql`select to_char(d.day, 'YYYY-MM-DD') as date, count(c.id)::int as count
        from generate_series(
          (${r.from}::timestamptz at time zone ${timeZone})::date,
          ((${r.to}::timestamptz - interval '1 millisecond') at time zone ${timeZone})::date,
          interval '1 day'
        ) as d(day)
        left join contacts c
          on (c.created_at at time zone ${timeZone})::date = d.day::date
          and c.created_at >= ${r.from} and c.created_at < ${r.to}
        group by d.day order by d.day`,
  );
}

/** Mensagens enviadas por semana (segunda-feira): IA × pessoas (CRM e celular da empresa). */
/** Mensagens enviadas por semana (segunda-feira no fuso da organização); semanas vazias vêm com zero. */
export async function messagesByAuthorWeekly(tx: Tx, r: Range, timeZone: string) {
  const last = new Date(r.to.getTime() - 1);
  return rows<{ week: string; agent: number; humans: number }>(
    tx,
    sql`with weeks as (
          select generate_series(
            date_trunc('week', ${r.from}::timestamptz at time zone ${timeZone}),
            date_trunc('week', ${last}::timestamptz at time zone ${timeZone}),
            interval '1 week'
          ) as week
        ),
        counts as (
          select date_trunc('week', m.sent_at at time zone ${timeZone}) as week,
            count(*) filter (where m.author like 'agent:%')::int as agent,
            count(*) filter (where m.author like 'user:%' or m.author = 'team_phone')::int as humans
          from messages m
          where m.direction = 'out' and m.sent_at >= ${r.from} and m.sent_at < ${r.to}
          group by 1
        )
        select to_char(w.week, 'YYYY-MM-DD') as week,
          coalesce(c.agent, 0)::int as agent, coalesce(c.humans, 0)::int as humans
        from weeks w left join counts c on c.week = w.week
        order by w.week`,
  );
}

export async function appointmentsByStatus(tx: Tx, r: Range, locationId: string | null) {
  const found = await rows<{ status: schema.AppointmentStatus; count: number }>(
    tx,
    sql`select status, count(*)::int as count from appointments
        where starts_at >= ${r.from} and starts_at < ${r.to} ${locationFilter(locationId)}
        group by status`,
  );
  const by = new Map(found.map((f) => [f.status, f.count]));
  return schema.APPOINTMENT_STATUSES.map((status) => ({ status, count: by.get(status) ?? 0 }));
}

/** Agendamentos (sem cancelados) por unidade; unidades arquivadas só aparecem se tiverem algum. */
export async function appointmentsByLocation(tx: Tx, r: Range) {
  const found = await rows<{ location_id: string; name: string; count: number }>(
    tx,
    sql`select l.id as location_id, l.name, count(a.id)::int as count
        from locations l
        left join appointments a on a.location_id = l.id
          and a.starts_at >= ${r.from} and a.starts_at < ${r.to} and a.status <> 'cancelado'
        where l.archived_at is null or a.id is not null
        group by l.id, l.name
        order by count desc, l.name`,
  );
  return found.map((f) => ({ locationId: f.location_id, name: f.name, count: f.count }));
}

/** Hoje e amanhã (no fuso da organização), ainda por acontecer. */
export async function upcomingAppointments(
  tx: Tx,
  now: Date,
  timeZone: string,
  locationId: string | null,
) {
  const a = schema.appointments;
  const rowsFound = await tx
    .select()
    .from(a)
    .where(
      and(
        gte(a.startsAt, now),
        lt(
          a.startsAt,
          sql`(date_trunc('day', ${now}::timestamptz at time zone ${timeZone}) + interval '2 day') at time zone ${timeZone}`,
        ),
        inArray(a.status, ["pre_reservado", "confirmado"]),
        locationId ? eq(a.locationId, locationId) : undefined,
      ),
    )
    .orderBy(asc(a.startsAt), asc(a.id))
    .limit(50);
  return presentAppointments(tx, rowsFound);
}
