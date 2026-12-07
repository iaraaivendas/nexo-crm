/** Painel calculado a partir do banco mock, para os números baterem com as listas. */
import type { AppointmentStatus } from "../features/agenda/types.ts";
import type { Dashboard, FunnelStage, Metric } from "../features/dashboard/types.ts";
import type { Db, DbOrg, DbTimeline } from "./db-types.ts";
import { DAY, localMidnight, TZ_OFFSET } from "./seed.ts";
import { awaitingSince, toAppointment } from "./views.ts";

function metric(value: number | null, previous: number | null): Metric {
  const delta =
    value !== null && previous !== null && previous !== 0 ? (value - previous) / previous : null;
  return { value, previous, delta };
}
function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}
const ts = (iso: string) => new Date(iso).getTime();

export function computeDashboard(
  db: Db,
  org: DbOrg,
  params: { from: string; to: string; pipelineId?: string | null; locationId?: string | null },
): Dashboard {
  const from = ts(params.from);
  const to = ts(params.to);
  const span = to - from;
  const pFrom = from - span;
  const pTo = from;
  const now = Date.now();
  const inRange = (t: number, a: number, b: number) => t >= a && t < b;

  const pipelines = db.pipelines.filter((p) => p.orgId === org.id && !p.archivedAt);
  const pipeline =
    pipelines.find((p) => p.id === params.pipelineId) ??
    pipelines.find((p) => p.isDefault) ??
    pipelines[0];
  const location = params.locationId
    ? db.locations.find((l) => l.id === params.locationId)
    : undefined;

  const deals = db.deals.filter((d) => d.orgId === org.id);
  const contactUnit = (contactId: string) =>
    deals.find((d) => d.contactId === contactId)?.fields.unidade as string | undefined;
  const contactOk = (contactId: string) => !location || contactUnit(contactId) === location.name;

  /* Contatos novos */
  const contacts = db.contacts.filter((c) => c.orgId === org.id && contactOk(c.id));
  const countContacts = (a: number, b: number) =>
    contacts.filter((c) => inRange(ts(c.createdAt), a, b)).length;

  /* Conversas */
  const convs = db.conversations.filter((c) => c.orgId === org.id && contactOk(c.contactId));
  const open = convs.filter((c) => c.status === "aberta");
  const awaiting = open.filter((c) => awaitingSince(db, c));

  /* 1ª resposta: primeira saída depois da primeira entrada, qualquer autor */
  const firstResponse = (a: number, b: number) => {
    const out: number[] = [];
    for (const c of convs) {
      const msgs = db.messages.filter((m) => m.conversationId === c.id);
      const firstIn = msgs.find((m) => m.direction === "in");
      if (!firstIn || !inRange(ts(firstIn.sentAt), a, b)) continue;
      const reply = msgs.find((m) => m.direction === "out" && ts(m.sentAt) >= ts(firstIn.sentAt));
      if (reply) out.push((ts(reply.sentAt) - ts(firstIn.sentAt)) / 1000);
    }
    return median(out);
  };

  /* Resposta humana depois do handoff */
  const handoffs = (a: number, b: number) =>
    db.timeline.filter(
      (t) =>
        t.orgId === org.id &&
        t.type === "handoff" &&
        contactOk(t.contactId) &&
        inRange(ts(t.occurredAt), a, b),
    );
  const humanAfterHandoff = (a: number, b: number) => {
    const out: number[] = [];
    for (const h of handoffs(a, b)) {
      const conv = convs.find((c) => c.contactId === h.contactId);
      if (!conv) continue;
      const reply = db.messages.find(
        (m) =>
          m.conversationId === conv.id &&
          m.author.type === "user" &&
          ts(m.sentAt) >= ts(h.occurredAt),
      );
      if (reply) out.push((ts(reply.sentAt) - ts(h.occurredAt)) / 1000);
    }
    return median(out);
  };

  /* Agendamentos */
  const appts = db.appointments.filter(
    (a) => a.orgId === org.id && (!location || a.locationId === location.id),
  );
  const apptsIn = (a: number, b: number) =>
    appts.filter((x) => inRange(ts(x.startsAt), a, b) && x.status !== "cancelado");
  const confirmedCount = (a: number, b: number) =>
    apptsIn(a, b).filter((x) => x.status === "confirmado" || x.status === "realizado").length;
  const attendance = (a: number, b: number) => {
    const list = appts.filter((x) => inRange(ts(x.startsAt), a, b));
    const done = list.filter((x) => x.status === "realizado").length;
    const miss = list.filter((x) => x.status === "nao_compareceu").length;
    return { rate: done + miss ? done / (done + miss) : null, miss };
  };

  /* Funil e vendas */
  const stageEvents = db.timeline.filter(
    (t): t is Extract<DbTimeline, { type: "etapa" }> =>
      t.orgId === org.id && t.type === "etapa" && contactOk(t.contactId),
  );
  const dealPipeline = (dealId: string | null) => deals.find((d) => d.id === dealId)?.pipelineId;
  const wonStageNames = new Set(
    db.pipelines
      .filter((p) => p.orgId === org.id)
      .flatMap((p) => p.stages.filter((s) => s.kind === "won").map((s) => `${p.name}|${s.name}`)),
  );
  const won = (a: number, b: number) => {
    const evs = stageEvents.filter(
      (e) =>
        inRange(ts(e.occurredAt), a, b) &&
        wonStageNames.has(`${e.data.pipelineName}|${e.data.to.name}`),
    );
    const value = evs.reduce(
      (sum, e) => sum + (deals.find((d) => d.id === e.dealId)?.value ?? 0),
      0,
    );
    return { value, count: evs.length };
  };

  const funnel: FunnelStage[] = [];
  if (pipeline) {
    const stages = [...pipeline.stages].sort((a, b) => a.order - b.order);
    const evs = stageEvents.filter((e) => dealPipeline(e.dealId) === pipeline.id);
    let prevEntered: number | null = null;
    for (const s of stages) {
      const entered = evs.filter(
        (e) => e.data.to.name === s.name && inRange(ts(e.occurredAt), from, to),
      ).length;
      const exited = evs.filter(
        (e) => e.data.from?.name === s.name && inRange(ts(e.occurredAt), from, to),
      );
      const durations: number[] = [];
      for (const ex of exited) {
        const enter = evs
          .filter(
            (e) =>
              e.dealId === ex.dealId &&
              e.data.to.name === s.name &&
              ts(e.occurredAt) <= ts(ex.occurredAt),
          )
          .at(-1);
        if (enter) durations.push((ts(ex.occurredAt) - ts(enter.occurredAt)) / 1000);
      }
      const nowCount = deals.filter(
        (d) => d.pipelineId === pipeline.id && d.stageId === s.id && contactOk(d.contactId),
      ).length;
      const lateral = s.kind === "lost";
      funnel.push({
        stageId: s.id,
        stageKey: s.key,
        name: s.name,
        color: s.color,
        kind: s.kind,
        entered,
        exited: exited.length,
        now: nowCount,
        conversionFromPrevious:
          lateral || prevEntered === null || prevEntered === 0 ? null : entered / prevEntered,
        avgTimeInStageSec: durations.length
          ? durations.reduce((x, y) => x + y, 0) / durations.length
          : null,
      });
      if (!lateral) prevEntered = entered;
    }
  }

  /* Séries */
  const leadsPerDay: Dashboard["leadsPerDay"] = [];
  for (let d = localMidnight(from); d < to; d += DAY) {
    const date = new Date(d - TZ_OFFSET).toISOString().slice(0, 10);
    leadsPerDay.push({ date, count: countContacts(Math.max(d, from), Math.min(d + DAY, to)) });
  }

  const monday = (t: number) => {
    const m = localMidnight(t);
    const wd = new Date(m - TZ_OFFSET).getUTCDay();
    return m - ((wd + 6) % 7) * DAY;
  };
  const weeks: Dashboard["messagesByAuthorWeekly"] = [];
  const convIds = new Set(convs.map((c) => c.id));
  const outs = db.messages.filter((m) => convIds.has(m.conversationId) && m.direction === "out");
  for (let w = monday(from); w < to; w += 7 * DAY) {
    const a = Math.max(w, from);
    const b = Math.min(w + 7 * DAY, to);
    const list = outs.filter((m) => inRange(ts(m.sentAt), a, b));
    weeks.push({
      week: new Date(w - TZ_OFFSET).toISOString().slice(0, 10),
      agent: list.filter((m) => m.author.type === "agent").length,
      humans: list.filter((m) => m.author.type === "user" || m.author.type === "team_phone").length,
    });
  }

  const statuses: AppointmentStatus[] = [
    "confirmado",
    "realizado",
    "pre_reservado",
    "nao_compareceu",
    "cancelado",
  ];
  const periodAppts = appts.filter((x) => inRange(ts(x.startsAt), from, to));
  const att = attendance(from, to);
  const attPrev = attendance(pFrom, pTo);
  const wonNow = won(from, to);
  const today = localMidnight(now);
  const handoffCount = handoffs(from, to).length;

  return {
    period: { from: params.from, to: params.to },
    previous: { from: new Date(pFrom).toISOString(), to: new Date(pTo).toISOString() },
    pipeline: pipeline ? { id: pipeline.id, name: pipeline.name } : null,
    cards: {
      newContacts: metric(countContacts(from, to), countContacts(pFrom, pTo)),
      openConversations: {
        ...metric(open.length, null),
        unassigned: open.filter((c) => !c.assignedTo).length,
      },
      awaitingHuman: metric(awaiting.length, null),
      firstResponseMedianSec: metric(firstResponse(from, to), firstResponse(pFrom, pTo)),
      humanAfterHandoffMedianSec: {
        ...metric(humanAfterHandoff(from, to), humanAfterHandoff(pFrom, pTo)),
        handoffs: handoffCount,
      },
      appointments: {
        ...metric(apptsIn(from, to).length, apptsIn(pFrom, pTo).length),
        confirmed: confirmedCount(from, to),
      },
      attendanceRate: { ...metric(att.rate, attPrev.rate), noShow: att.miss },
      wonValue: { ...metric(wonNow.value, won(pFrom, pTo).value), count: wonNow.count },
    },
    funnel,
    leadsPerDay,
    messagesByAuthorWeekly: weeks,
    appointmentsByStatus: statuses.map((status) => ({
      status,
      count: periodAppts.filter((x) => x.status === status).length,
    })),
    appointmentsByLocation: db.locations
      .filter((l) => l.orgId === org.id && (!location || l.id === location.id))
      .map((l) => ({
        locationId: l.id,
        name: l.name,
        count: periodAppts.filter((x) => x.locationId === l.id && x.status !== "cancelado").length,
      })),
    upcomingAppointments: appts
      .filter(
        (x) =>
          ts(x.startsAt) + x.durationMin * 60_000 >= now &&
          ts(x.startsAt) < today + 2 * DAY &&
          x.status !== "cancelado",
      )
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .map((x) => toAppointment(db, x)),
    awaitingHumanList: awaiting
      .map((c) => {
        const contact = db.contacts.find((x) => x.id === c.contactId);
        const last = db.messages.filter((m) => m.conversationId === c.id).at(-1);
        return {
          conversationId: c.id,
          contact: { id: c.contactId, name: contact?.name ?? "" },
          lastMessageText: last?.text ?? null,
          waitingSince: awaitingSince(db, c) as string,
        };
      })
      .sort((a, b) => a.waitingSince.localeCompare(b.waitingSince)),
  };
}
