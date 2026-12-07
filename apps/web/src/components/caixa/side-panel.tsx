import { Link } from "@tanstack/react-router";
import { CalendarPlus, Hand, Plus } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useLocations } from "../../features/agenda/api.ts";
import { useContact, useTimeline, useUpdateContact } from "../../features/contacts/api.ts";
import type { ContactDetail, TimelineEvent } from "../../features/contacts/types.ts";
import type { ConversationDetail } from "../../features/conversations/types.ts";
import { useCreateDeal, useDeal, useUpdateDeal } from "../../features/deals/api.ts";
import type { Deal, DealFields, Temperature } from "../../features/deals/types.ts";
import { useMembers } from "../../features/members/api.ts";
import { usePipelines } from "../../features/pipelines/api.ts";
import { dayKey, formatDayMonth, formatPhone, formatTime } from "../../lib/format.ts";
import { errorMessage } from "../states.tsx";
import { TagEditor } from "../tag-editor.tsx";
import { Button } from "../ui/button.tsx";
import { Input, Select, Textarea } from "../ui/input.tsx";
import { SoftText } from "../ui/motion-text.tsx";
import { SkeletonLines } from "../ui/reveal.tsx";
import { toast } from "../ui/toast.tsx";

type SaveState = "" | "Salvando…" | "Salvo";

function useSaveState() {
  const [state, setState] = useState<SaveState>("");
  useEffect(() => {
    if (state !== "Salvo") return;
    const t = window.setTimeout(() => setState(""), 1800);
    return () => window.clearTimeout(t);
  }, [state]);
  return [state, setState] as const;
}

function CardHead({
  title,
  state,
  action,
}: {
  title: string;
  state?: SaveState;
  action?: ReactNode;
}) {
  return (
    <div className="panel-card-head">
      <span className="label">{title}</span>
      <span className="panel-card-aside">
        {state !== undefined ? <SoftText text={state} className="muted panel-save" /> : null}
        {action}
      </span>
    </div>
  );
}

/** Campo que grava ao sair (blur) ou com Enter, só quando o valor mudou. */
function BlurField({
  label,
  value,
  onSave,
  type = "text",
  placeholder,
  disabled,
  inputMode,
}: {
  label: string;
  value: string;
  onSave: (v: string) => void;
  type?: string;
  placeholder?: string;
  disabled?: boolean;
  inputMode?: "decimal" | "email" | "text";
}) {
  const id = useId();
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => {
    if (v.trim() !== value.trim()) onSave(v.trim());
  };
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <Input
        id={id}
        type={type}
        value={v}
        placeholder={placeholder}
        disabled={disabled}
        inputMode={inputMode}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setV(value);
        }}
      />
    </div>
  );
}

/** Ficha do contato e card do funil, editáveis sem sair da conversa (PLANO Task 18). */
export function SidePanel({ conversation }: { conversation: ConversationDetail }) {
  const contact = useContact(conversation.contact.id);
  return (
    <div className="side-panel">
      {contact.data ? (
        <>
          <ContactCard contact={contact.data} />
          <DealCard conversation={conversation} contact={contact.data} />
          <MiniTimeline contactId={contact.data.id} />
        </>
      ) : (
        <div className="card panel-card">
          <SkeletonLines rows={6} />
        </div>
      )}
    </div>
  );
}

function ContactCard({ contact }: { contact: ContactDetail }) {
  const update = useUpdateContact();
  const [state, setState] = useSaveState();
  const notesId = useId();
  const [notes, setNotes] = useState(contact.notes ?? "");
  useEffect(() => setNotes(contact.notes ?? ""), [contact.notes]);
  const save = (patch: Parameters<typeof update.mutate>[0]) => {
    setState("Salvando…");
    update.mutate(patch, {
      onSuccess: () => setState("Salvo"),
      onError: (e) => {
        setState("");
        toast.error(errorMessage(e));
      },
    });
  };
  return (
    <section className="card panel-card" aria-label="Contato">
      <CardHead
        title="Contato"
        state={state}
        action={
          <Link to="/contatos/$id" params={{ id: contact.id }} className="link link--sm">
            Abrir ficha
          </Link>
        }
      />
      <div className="panel-grid panel-grid--one">
        <BlurField
          label="Nome"
          value={contact.name}
          onSave={(name) => name && save({ id: contact.id, name })}
        />
        <div className="field">
          <span className="field-label">Telefone</span>
          <span className="mono panel-static">{formatPhone(contact.phone)}</span>
        </div>
        <BlurField
          label="E-mail"
          type="email"
          inputMode="email"
          value={contact.email ?? ""}
          placeholder="nome@exemplo.com"
          onSave={(email) => save({ id: contact.id, email: email || null })}
        />
        <BlurField
          label="Origem"
          value={contact.origin ?? ""}
          placeholder="Instagram, indicação…"
          onSave={(origin) => save({ id: contact.id, origin: origin || null })}
        />
      </div>
      <TagEditor tags={contact.tags} onChange={(tags) => save({ id: contact.id, tags })} />
      <div className="field">
        <label className="field-label" htmlFor={notesId}>
          Observações
        </label>
        <Textarea
          id={notesId}
          rows={2}
          value={notes}
          placeholder="Algo que a equipe precisa saber"
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => {
            if (notes.trim() !== (contact.notes ?? "").trim())
              save({ id: contact.id, notes: notes.trim() || null });
          }}
        />
      </div>
    </section>
  );
}

const TEMPERATURES: { value: Temperature; label: string; color: string }[] = [
  { value: "quente", label: "Quente", color: "var(--hot)" },
  { value: "morno", label: "Morno", color: "var(--warm)" },
  { value: "frio", label: "Frio", color: "var(--cold)" },
];

function DealCard({
  conversation,
  contact,
}: {
  conversation: ConversationDetail;
  contact: ContactDetail;
}) {
  const dealId = conversation.deal?.id ?? contact.deal?.id ?? null;
  const deal = useDeal(dealId);
  const pipelines = usePipelines();
  const create = useCreateDeal();

  if (!dealId) {
    const def =
      pipelines.data?.find((p) => p.isDefault && !p.archivedAt) ??
      pipelines.data?.find((p) => !p.archivedAt);
    return (
      <section className="card panel-card" aria-label="Card no funil">
        <CardHead title="Card no funil" />
        <p className="muted" style={{ fontSize: 13 }}>
          Este contato ainda não tem card em nenhum funil.
        </p>
        <Button
          disabled={!def || create.isPending}
          onClick={() =>
            def &&
            create.mutate(
              { pipelineId: def.id, contactId: contact.id },
              {
                onSuccess: () => toast(`Card criado em ${def.name}`),
                onError: (e) => toast.error(errorMessage(e)),
              },
            )
          }
        >
          <Plus aria-hidden="true" />
          Criar card{def ? ` em ${def.name}` : ""}
        </Button>
      </section>
    );
  }
  if (!deal.data) {
    return (
      <section className="card panel-card" aria-label="Card no funil">
        <CardHead title="Card no funil" />
        <SkeletonLines rows={4} />
      </section>
    );
  }
  return <DealEditor deal={deal.data} contact={contact} conversation={conversation} />;
}

function DealEditor({
  deal,
  contact,
  conversation,
}: {
  deal: Deal;
  contact: ContactDetail;
  conversation: ConversationDetail;
}) {
  const pipelines = usePipelines();
  const members = useMembers();
  const locations = useLocations();
  const update = useUpdateDeal();
  const [state, setState] = useSaveState();
  const stageId = useId();
  const ownerId = useId();
  const tempId = useId();
  const unitId = useId();
  const pipeline = pipelines.data?.find((p) => p.id === deal.pipelineId);
  const readOnly = pipeline?.readOnly ?? false;
  const hasAgent = Boolean(contact.ai) || deal.origin === "agent" || pipeline?.usedByAgent;
  const save = (patch: Omit<Parameters<typeof update.mutate>[0], "id">) => {
    setState("Salvando…");
    update.mutate(
      { id: deal.id, ...patch },
      {
        onSuccess: () => setState("Salvo"),
        onError: (e) => {
          setState("");
          toast.error(errorMessage(e));
        },
      },
    );
  };
  const saveField = (key: keyof DealFields, value: string) =>
    save({ fields: { ...deal.fields, [key]: value || undefined } });
  const handoff = conversation.handoff ?? deal.handoff;
  const preReserva = deal.fields.pre_reserva ?? contact.ai?.preReserva ?? null;

  return (
    <section className="card panel-card" aria-label="Card no funil">
      <CardHead
        title="Card no funil"
        state={state}
        action={
          <Link
            to="/funil"
            search={{ pipelineId: deal.pipelineId, stageId: deal.stageId }}
            className="link link--sm"
          >
            Ver no funil
          </Link>
        }
      />
      <div className="muted" style={{ fontSize: 12 }}>
        Funil <strong className="panel-strong">{pipeline?.name ?? "—"}</strong>
        {readOnly ? " · só leitura (passou do limite do plano)" : null}
      </div>
      <div className="field">
        <label className="field-label" htmlFor={stageId}>
          Etapa
        </label>
        <Select
          id={stageId}
          value={deal.stageId}
          disabled={readOnly}
          onChange={(e) => save({ stageId: e.target.value })}
        >
          {(pipeline?.stages ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="panel-grid">
        <div className="field panel-span">
          <label className="field-label" htmlFor={ownerId}>
            Responsável
          </label>
          <Select
            id={ownerId}
            value={deal.assignedTo?.id ?? ""}
            disabled={readOnly}
            onChange={(e) => save({ assignedTo: e.target.value || null })}
          >
            <option value="">Ninguém</option>
            {(members.data ?? [])
              .filter((m) => m.active || m.userId === deal.assignedTo?.id)
              .map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
          </Select>
        </div>
        <BlurField
          label="Valor (R$)"
          inputMode="decimal"
          value={deal.value === null ? "" : String(deal.value).replace(".", ",")}
          placeholder="0"
          disabled={readOnly}
          onSave={(v) => {
            const n = v ? Number(v.replace(/\./g, "").replace(",", ".")) : null;
            if (n !== null && !Number.isFinite(n)) {
              toast.error("Valor inválido. Use só números, como 1500 ou 1500,50.");
              return;
            }
            save({ value: n });
          }}
        />
        {hasAgent ? (
          <>
            <div className="field">
              <label className="field-label" htmlFor={tempId}>
                Temperatura
              </label>
              <Select
                id={tempId}
                value={deal.fields.temperatura ?? ""}
                disabled={readOnly}
                onChange={(e) => saveField("temperatura", e.target.value)}
              >
                <option value="">—</option>
                {TEMPERATURES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="field">
              <label className="field-label" htmlFor={unitId}>
                Unidade
              </label>
              <Select
                id={unitId}
                value={deal.fields.unidade ?? ""}
                disabled={readOnly}
                onChange={(e) => saveField("unidade", e.target.value)}
              >
                <option value="">—</option>
                {(locations.data ?? []).map((l) => (
                  <option key={l.id} value={l.name}>
                    {l.name}
                  </option>
                ))}
                {deal.fields.unidade &&
                !(locations.data ?? []).some((l) => l.name === deal.fields.unidade) ? (
                  <option value={deal.fields.unidade}>{deal.fields.unidade}</option>
                ) : null}
              </Select>
            </div>
            <BlurField
              label="Procedimento"
              value={deal.fields.procedimento ?? ""}
              disabled={readOnly}
              onSave={(v) => saveField("procedimento", v)}
            />
          </>
        ) : null}
      </div>
      <TagEditor
        label="Tags do card"
        tags={deal.tags}
        disabled={readOnly}
        onChange={(tags) => save({ tags })}
      />
      {handoff?.active || preReserva ? (
        <div className="panel-handoff">
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span className="chip chip-hand">
              <Hand aria-hidden="true" />
              {handoff?.reason ? capitalize(handoff.reason) : "Pedido de agendamento"}
            </span>
            <span className="muted" style={{ fontSize: 12 }}>
              pela Ana{handoff?.to ? ` · para ${handoff.to}` : ""}
            </span>
          </div>
          {preReserva ? <p className="panel-quote">“{preReserva}”</p> : null}
          <Button asChild variant="primary">
            <Link to="/agenda" search={{ novo: true, contactId: contact.id, dealId: deal.id }}>
              <CalendarPlus aria-hidden="true" />
              Criar agendamento
            </Link>
          </Button>
          <span className="muted" style={{ fontSize: 11 }}>
            Abre com contato, unidade e procedimento preenchidos.
          </span>
        </div>
      ) : null}
    </section>
  );
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function describe(e: TimelineEvent): string {
  switch (e.type) {
    case "mensagem":
      return `${e.data.count} mensagens na conversa`;
    case "etapa":
      return e.data.from
        ? `moveu de ${e.data.from.name} para ${e.data.to.name}`
        : `criou o card em ${e.data.to.name}`;
    case "handoff":
      return e.data.active
        ? `passou o bastão${e.data.to ? ` para ${e.data.to}` : ""}${e.data.reason ? ` · ${e.data.reason}` : ""}`
        : "encerrou o bastão";
    case "agendamento":
      return `${e.data.action === "criado" ? "agendou" : e.data.action === "cancelado" ? "cancelou" : "alterou"} ${e.data.subject} · ${formatDayMonth(e.data.startsAt)} ${formatTime(e.data.startsAt)}`;
    case "atribuicao":
      return e.data.to ? `atribuiu a ${e.data.to.name}` : "tirou a atribuição";
    case "edicao":
      return `editou ${e.data.fields.join(", ")}`;
    case "sistema":
      return e.data.text;
  }
}

function who(e: TimelineEvent): string {
  if (e.author.type === "user" || e.author.type === "agent") return e.author.name;
  if (e.author.type === "contact") return "Contato";
  return "Sistema";
}

function MiniTimeline({ contactId }: { contactId: string }) {
  const tl = useTimeline(contactId);
  const items = (tl.data ?? []).filter((e) => e.type !== "mensagem").slice(0, 5);
  const today = dayKey(Date.now());
  return (
    <section className="card panel-card" aria-label="Linha do tempo">
      <CardHead
        title="Linha do tempo"
        action={
          <Link to="/contatos/$id" params={{ id: contactId }} className="link link--sm">
            Ver tudo
          </Link>
        }
      />
      {tl.isLoading ? (
        <SkeletonLines rows={3} />
      ) : items.length ? (
        <ol className="mini-tl">
          {items.map((e) => (
            <li key={e.id} className="mini-tl-item">
              <span className="muted num mini-tl-time">
                {dayKey(e.occurredAt) === today
                  ? formatTime(e.occurredAt)
                  : formatDayMonth(e.occurredAt)}
              </span>
              <span>
                <strong className="panel-strong">{who(e)}</strong> {describe(e)}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted" style={{ fontSize: 13 }}>
          Nada registrado ainda.
        </p>
      )}
    </section>
  );
}
