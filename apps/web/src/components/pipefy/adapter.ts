/**
 * Ponte entre os dados reais do Nexo (API) e os componentes do layout Pipefy (`components/pipefy`),
 * que vieram do clone feito com /reanimate. Os componentes ficam iguais ao clone; só os dados
 * passam por aqui.
 */
import type { TimelineEvent } from "../../features/contacts/types.ts";
import type { Deal as RealDeal, DealPatch as RealDealPatch } from "../../features/deals/types.ts";
import type { Member as RealMember } from "../../features/members/types.ts";
import type { Pipeline as RealPipeline } from "../../features/pipelines/types.ts";
import { formatPhoneBR } from "./format.ts";
import type { Deal, DealFields, Member, Pipeline, Temperatura, TimelineEntry } from "./types.ts";

const TEMP_IN: Record<string, Temperatura> = { frio: "fria", morno: "morna", quente: "quente" };
const TEMP_OUT: Record<Temperatura, string> = { fria: "frio", morna: "morno", quente: "quente" };

export function toPipefyPipeline(p: RealPipeline, agentName: string | null): Pipeline {
  return {
    id: p.id,
    name: p.name,
    isDefault: p.isDefault,
    agentName: p.usedByAgent ? agentName : null,
    stages: [...p.stages]
      .sort((a, b) => a.order - b.order)
      .map((s) => ({
        id: s.id,
        key: s.key,
        name: s.name,
        color: s.color,
        kind: s.kind,
        isInitial: s.isInitial,
      })),
  };
}

const text = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

export function toPipefyDeal(d: RealDeal, history: TimelineEntry[] = []): Deal {
  const fields: DealFields = {
    procedimento: text(d.fields.procedimento),
    unidade: text(d.fields.unidade),
    temperatura: d.fields.temperatura ? TEMP_IN[d.fields.temperatura] : undefined,
    observacoes: text(d.fields.observacoes),
  };
  return {
    id: d.id,
    pipelineId: d.pipelineId,
    stageId: d.stageId,
    title: d.title,
    contactName: d.contact.name,
    phone: formatPhoneBR(d.contact.phone) ?? d.contact.phone,
    value: d.value,
    assignedTo: d.assignedTo?.id ?? null,
    tags: d.tags,
    fields,
    origin: d.origin,
    aiHandling: d.aiHandling,
    handoff: d.handoff
      ? {
          ativo: d.handoff.active,
          destino: d.handoff.to ?? "equipe",
          motivo: d.handoff.reason ?? "",
        }
      : null,
    // vencimento mora nos campos livres do card (fields.vencimento, ISO)
    dueAt: text(d.fields.vencimento) ?? null,
    enteredStageAt: d.enteredStageAt,
    lastInteractionAt: d.lastInteractionAt ?? d.enteredStageAt,
    createdAt: d.createdAt,
    history,
    contactId: d.contact.id,
    phoneLocked: d.conversationId !== null,
    // o pedido some quando o agendamento já existe
    preReserva: d.nextAppointment ? null : (text(d.fields.pre_reserva) ?? null),
  };
}

export function toPipefyMembers(members: RealMember[]): Member[] {
  return members.filter((m) => m.active).map((m) => ({ id: m.userId, name: m.name }));
}

function authorKey(e: TimelineEvent): string {
  if (e.author.type === "user") return `user:${e.author.id}`;
  if (e.author.type === "agent") return `agent:${e.author.name.toLowerCase()}`;
  return "system";
}

function eventText(e: TimelineEvent): string {
  switch (e.type) {
    case "etapa":
      return "Card movido de fase";
    case "mensagem":
      return e.data.count === 1
        ? "1 mensagem na conversa"
        : `${e.data.count} mensagens na conversa`;
    case "handoff":
      return e.data.active
        ? `Passou para ${e.data.to ?? "a equipe"}`
        : "Atendimento devolvido à IA";
    case "agendamento":
      return `Agendamento ${e.data.action}: ${e.data.subject}`;
    case "atribuicao":
      return e.data.to ? `Responsável: ${e.data.to.name}` : "Responsável removido";
    case "edicao":
      return `Card editado: ${e.data.fields.join(", ")}`;
    case "sistema":
      return e.data.text;
  }
}

/** Linha do tempo do contato no formato do histórico do card (mais recente primeiro). */
export function toPipefyHistory(events: TimelineEvent[], pipeline: Pipeline): TimelineEntry[] {
  return events.map((e) => ({
    id: e.id,
    at: e.occurredAt,
    author: authorKey(e),
    text: eventText(e),
    stageId:
      e.type === "etapa" ? pipeline.stages.find((s) => s.name === e.data.to.name)?.id : undefined,
  }));
}

export type PipefyPatch = Partial<
  Pick<Deal, "title" | "value" | "assignedTo" | "tags" | "dueAt">
> & { fields?: DealFields };

/** Edição feita no card aberto, no formato do `PATCH /api/org/deals/:id`. */
export function toDealPatch(patch: PipefyPatch): RealDealPatch {
  const out: RealDealPatch = {};
  if (patch.title !== undefined) out.title = patch.title;
  if (patch.value !== undefined) out.value = patch.value;
  if (patch.assignedTo !== undefined) out.assignedTo = patch.assignedTo;
  if (patch.tags !== undefined) out.tags = patch.tags;
  if (patch.fields) {
    // chave presente com undefined = campo apagado: vai null, senão o JSON a descarta
    const fields: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(patch.fields)) {
      if (k === "temperatura") fields[k] = v ? TEMP_OUT[v as Temperatura] : null;
      else fields[k] = (v as string | undefined) ?? null;
    }
    out.fields = fields;
  }
  if (patch.dueAt !== undefined) out.fields = { ...out.fields, vencimento: patch.dueAt };
  return out;
}

/** Edição que desfaz `patch`: os valores de antes, só das chaves que ele muda. */
export function undoPatch(deal: Deal, patch: PipefyPatch): PipefyPatch {
  const out: PipefyPatch = {};
  if (patch.title !== undefined) out.title = deal.title;
  if (patch.value !== undefined) out.value = deal.value;
  if (patch.assignedTo !== undefined) out.assignedTo = deal.assignedTo;
  if (patch.tags !== undefined) out.tags = deal.tags;
  if (patch.dueAt !== undefined) out.dueAt = deal.dueAt;
  if (patch.fields) {
    const before: DealFields = {};
    for (const k of Object.keys(patch.fields) as (keyof DealFields)[]) {
      Object.assign(before, { [k]: deal.fields[k] });
    }
    out.fields = before;
  }
  return out;
}

/** "+55 51 99999-0105" → "+5551999990105" */
export function phoneToE164(formatted: string): string {
  return `+${formatted.replace(/\D/g, "")}`;
}
