import { Link } from "@tanstack/react-router";
import { CalendarPlus, Hand, Plus } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useLocations } from "../features/agenda/api.ts";
import type { ContactDetail } from "../features/contacts/types.ts";
import type { Handoff } from "../features/conversations/types.ts";
import { useCreateDeal, useDeal, useUpdateDeal } from "../features/deals/api.ts";
import { fieldPatch } from "../features/deals/fields.ts";
import {
  canClaimDeal,
  canEditDeal,
  DEAL_LOCK_HINT,
  useViewer,
} from "../features/deals/permissions.ts";
import type { Deal, DealFields, Temperature } from "../features/deals/types.ts";
import { useMembers } from "../features/members/api.ts";
import { usePipelines } from "../features/pipelines/api.ts";
import { parseMoney } from "../lib/format.ts";
import { errorMessage } from "./states.tsx";
import { TagEditor } from "./tag-editor.tsx";
import { Button } from "./ui/button.tsx";
import { Input, Select } from "./ui/input.tsx";
import { SoftText } from "./ui/motion-text.tsx";
import { SkeletonLines } from "./ui/reveal.tsx";
import { toast } from "./ui/toast.tsx";

export type SaveState = "" | "Salvando…" | "Salvo";

export function useSaveState() {
  const [state, setState] = useState<SaveState>("");
  useEffect(() => {
    if (state !== "Salvo") return;
    const t = window.setTimeout(() => setState(""), 1800);
    return () => window.clearTimeout(t);
  }, [state]);
  return [state, setState] as const;
}

export function CardHead({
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

/**
 * Campo que grava ao sair (blur) ou com Enter, só quando o valor mudou. `validate` devolve a
 * mensagem de erro (mostrada embaixo do campo, sem gravar) ou `null` quando o valor serve.
 */
export function BlurField({
  label,
  value,
  onSave,
  validate,
  type = "text",
  placeholder,
  disabled,
  inputMode,
}: {
  label: string;
  value: string;
  onSave: (v: string) => void;
  validate?: (v: string) => string | null;
  type?: string;
  placeholder?: string;
  disabled?: boolean;
  inputMode?: "decimal" | "email" | "text";
}) {
  const id = useId();
  const [v, setV] = useState(value);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setV(value), [value]);
  const commit = () => {
    const next = v.trim();
    if (next === value.trim()) return setError(null);
    const problem = validate?.(next) ?? null;
    setError(problem);
    if (!problem) onSave(next);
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
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-erro` : undefined}
        onChange={(e) => {
          setV(e.target.value);
          setError(null);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setV(value);
            setError(null);
          }
        }}
      />
      {error ? (
        <span id={`${id}-erro`} className="field-error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export const TEMPERATURES: { value: Temperature; label: string; color: string }[] = [
  { value: "quente", label: "Quente", color: "var(--hot)" },
  { value: "morno", label: "Morno", color: "var(--warm)" },
  { value: "frio", label: "Frio", color: "var(--cold)" },
];

/** Card do funil editável (etapa, responsável, valor, campos da IA, tags) ou "Criar card". */
export function DealCard({
  dealId,
  contact,
  handoff = null,
  showRequest = true,
}: {
  dealId: string | null;
  contact: ContactDetail;
  /** bastão da conversa, quando a tela já o tem; senão vale o do card */
  handoff?: Handoff | null;
  /** bloco do pedido de agendamento; a ficha mostra o pedido no cartão de agendamentos */
  showRequest?: boolean;
}) {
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
  return (
    <DealEditor deal={deal.data} contact={contact} handoff={handoff} showRequest={showRequest} />
  );
}

function DealEditor({
  deal,
  contact,
  handoff: convHandoff,
  showRequest,
}: {
  deal: Deal;
  contact: ContactDetail;
  handoff: Handoff | null;
  showRequest: boolean;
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
  const viewer = useViewer();
  const planReadOnly = pipeline?.readOnly ?? false;
  // vendedor só edita o card em que é o responsável (a regra vale no servidor)
  const locked = !canEditDeal(viewer, deal.assignedTo?.id);
  const readOnly = planReadOnly || locked;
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
  const saveField = (key: keyof DealFields & string, value: string) => save(fieldPatch(key, value));
  const handoff = convHandoff ?? deal.handoff;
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
        {planReadOnly ? " · só leitura (passou do limite do plano)" : null}
      </div>
      {locked ? (
        <p className="muted" role="note" style={{ fontSize: 12 }}>
          {DEAL_LOCK_HINT}{" "}
          {viewer && !planReadOnly && canClaimDeal(viewer, deal.assignedTo?.id) ? (
            <button
              type="button"
              className="link link--sm"
              onClick={() => save({ assignedTo: viewer.id })}
            >
              Ficar como responsável
            </button>
          ) : null}
        </p>
      ) : null}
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
          validate={(v) =>
            parseMoney(v).ok ? null : "Valor inválido. Use só números, como 1500 ou 1500,50."
          }
          onSave={(v) => {
            const parsed = parseMoney(v);
            if (parsed.ok) save({ value: parsed.value });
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
      {showRequest && (handoff?.active || preReserva) ? (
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

export function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
