import { Link } from "@tanstack/react-router";
import { type ReactNode, useRef, useState } from "react";
import type { PipefyPatch } from "./adapter.ts";
import { formatBRL, formatDateTime, formatShortDate, parseBRL } from "./format.ts";
import {
  IconActivity,
  IconArrowLeft,
  IconCalendar,
  IconHash,
  IconLink,
  IconMore,
  IconPhone,
  IconPin,
  IconSettings,
  IconSparkles,
  IconTag,
  IconText,
  IconThermo,
  IconUser,
  IconUserPlus,
  IconX,
} from "./icons.tsx";
import { useInlineDraft } from "./inline-draft.ts";
import { MoveStageDialog, MoveStageList } from "./move-stage.tsx";
import { Chip, inputClass, StageChip, stageVars, useDismiss, useEscape } from "./parts.tsx";
import type { Deal, DealFields, Member, Pipeline, Temperatura } from "./types.ts";

type UpdatePatch = PipefyPatch;
/** Edição do contato do card (nome e telefone moram no contato, não no card). */
export type ContactEdit = { name?: string; phone?: string };

const TEMPERATURAS: { value: Temperatura; label: string }[] = [
  { value: "fria", label: "Fria" },
  { value: "morna", label: "Morna" },
  { value: "quente", label: "Quente" },
];

function authorLabel(author: string, members: Member[]): string {
  if (author === "system") return "Sistema";
  if (author.startsWith("agent:")) return "Ana";
  const m = members.find((x) => `user:${x.id}` === author);
  return m?.name ?? "Equipe";
}

/** Botão fantasma do topo do card + popover ("Adicionar responsável", "Vencimento", "Adicionar etiquetas"). */
function HeaderAction({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 items-center gap-2 rounded px-1.5 text-[13px] text-ink hover:bg-chip"
      >
        <span className="text-ink-2">{icon}</span>
        {label}
      </button>
      {open && (
        <div className="absolute top-9 left-0 z-20 w-64 rounded-lg border border-line bg-white p-3 shadow-[0_8px_24px_rgba(20,38,43,0.16)]">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function FieldRow({
  icon,
  label,
  htmlFor,
  required = false,
  children,
}: {
  icon: ReactNode;
  label: string;
  /** id do campo editável: o rótulo vira <label> e dá nome ao campo */
  htmlFor?: string;
  required?: boolean;
  children: ReactNode;
}) {
  const text = (
    <>
      {required && <span aria-hidden="true">* </span>}
      {label}
    </>
  );
  return (
    <div className="grid grid-cols-[32px_minmax(0,1fr)] gap-y-1 py-2">
      <span className="pt-0.5 text-ink-2">{icon}</span>
      <div className="min-w-0">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-sm font-medium text-ink">
            {text}
          </label>
        ) : (
          <p className="text-sm font-medium text-ink">{text}</p>
        )}
        <div className="mt-1.5 text-[13px] text-ink">{children}</div>
      </div>
    </div>
  );
}

const selectClass = `${inputClass} appearance-none bg-[url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='16'%20height='16'%20fill='none'%20stroke='%2356676a'%20stroke-width='1.75'%20viewBox='0%200%2024%2024'%3E%3Cpath%20d='m6%209%206%206%206-6'/%3E%3C/svg%3E")] bg-[position:right_12px_center] bg-no-repeat pr-9`;

function HistoryPane({
  deal,
  pipeline,
  members,
  onUpdate,
  onUpdateContact,
  locked,
}: {
  deal: Deal;
  pipeline: Pipeline;
  members: Member[];
  onUpdate: (patch: UpdatePatch, text?: string) => void;
  onUpdateContact: (patch: ContactEdit) => void;
  /** quem não pode editar o card vê os dados, mas não muda */
  locked: boolean;
}) {
  const [show, setShow] = useState({ dados: true, atividades: true });
  const nome = useInlineDraft(deal.contactName, (name) => onUpdateContact({ name }), {
    required: true,
  });
  const fone = useInlineDraft(deal.phone, (phone) => onUpdateContact({ phone }), {
    required: true,
  });
  const filters = [
    { key: "dados" as const, label: "Dados do card", icon: <IconText size={14} /> },
    { key: "atividades" as const, label: "Atividades", icon: <IconActivity size={14} /> },
  ];
  return (
    <div className="px-5 py-4">
      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={show[f.key]}
            onClick={() => setShow((s) => ({ ...s, [f.key]: !s[f.key] }))}
            className={`flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors ${show[f.key] ? "border-primary/40 bg-[color-mix(in_srgb,var(--color-primary)_8%,white)] text-primary" : "border-line text-ink-2 hover:bg-paper"}`}
          >
            {f.icon}
            {f.label}
          </button>
        ))}
      </div>

      {show.dados && (
        <fieldset disabled={locked} className="mt-4 min-w-0">
          <FieldRow icon={<IconHash size={16} />} label="ID">
            <span className="text-ink-2">#{deal.id.replace("deal_", "")}</span>
          </FieldRow>
          <FieldRow icon={<IconCalendar size={16} />} label="Criado em">
            {formatDateTime(deal.createdAt)}
          </FieldRow>
          <FieldRow icon={<IconUser size={16} />} label="Nome" htmlFor="deal-nome" required>
            <input id="deal-nome" className={inputClass} autoComplete="off" {...nome} />
          </FieldRow>
          {deal.phoneLocked ? (
            <FieldRow icon={<IconPhone size={16} />} label="Telefone" required>
              {deal.phone}
              <span className="mt-0.5 block text-xs text-ink-2">
                Número da conversa no WhatsApp
              </span>
            </FieldRow>
          ) : (
            <FieldRow icon={<IconPhone size={16} />} label="Telefone" htmlFor="deal-fone" required>
              <input
                id="deal-fone"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                className={inputClass}
                {...fone}
              />
            </FieldRow>
          )}
          <FieldRow icon={<IconPin size={16} />} label="Origem">
            {deal.origin === "agent"
              ? "Ana (API de agentes)"
              : deal.origin === "auto"
                ? "Nova conversa no WhatsApp"
                : "Criado manualmente"}
          </FieldRow>
          <FieldRow icon={<IconUser size={16} />} label="Responsável" htmlFor="deal-resp">
            <select
              id="deal-resp"
              className={selectClass}
              value={deal.assignedTo ?? ""}
              onChange={(e) => {
                const id = e.currentTarget.value;
                const m = members.find((x) => x.id === id);
                onUpdate(
                  { assignedTo: id || null },
                  m ? `Responsável: ${m.name}` : "Responsável removido",
                );
              }}
            >
              <option value="">Sem responsável</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </FieldRow>
        </fieldset>
      )}

      {show.atividades && (
        <div className="mt-6">
          <h3 className="text-base font-semibold text-ink">Histórico</h3>
          <ol className="mt-3 flex flex-col gap-2">
            {deal.history.map((h) => {
              const st = h.stageId ? pipeline.stages.find((s) => s.id === h.stageId) : undefined;
              return (
                <li key={h.id} className="rounded-lg border border-line px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    {st ? (
                      <span
                        style={stageVars(st.color)}
                        className="truncate text-[13px] font-medium text-[color-mix(in_srgb,var(--stage)_85%,black)]"
                      >
                        {st.name}
                      </span>
                    ) : (
                      <span className="truncate text-[13px] font-medium text-ink">{h.text}</span>
                    )}
                    <time
                      dateTime={h.at}
                      title={formatDateTime(h.at)}
                      className="shrink-0 text-xs font-medium text-ink"
                    >
                      {formatShortDate(h.at)}
                    </time>
                  </div>
                  <p className="mt-1 text-xs text-ink-2">
                    {st ? `${h.text} · ` : ""}
                    {authorLabel(h.author, members)}
                  </p>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}

function CurrentPhasePane({
  deal,
  pipeline,
  unidades,
  locked,
  onUpdate,
}: {
  deal: Deal;
  pipeline: Pipeline;
  unidades: string[];
  locked: boolean;
  onUpdate: (patch: UpdatePatch, text?: string) => void;
}) {
  const stage = pipeline.stages.find((s) => s.id === deal.stageId);
  const [valorErro, setValorErro] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const setField = (patch: DealFields, label: string) =>
    onUpdate({ fields: patch }, `${label} atualizado`);

  const procedimento = useInlineDraft(deal.fields.procedimento ?? "", (v) =>
    setField({ procedimento: v || undefined }, "Procedimento"),
  );
  const observacoes = useInlineDraft(deal.fields.observacoes ?? "", (v) =>
    setField({ observacoes: v || undefined }, "Observações"),
  );
  const valor = useInlineDraft(
    deal.value === null ? "" : formatBRL(deal.value).replace(/^R\$\s/, ""),
    (v) => {
      const n = parseBRL(v);
      if (Number.isNaN(n)) return setValorErro("Valor inválido (ex.: 1.200,00)");
      setValorErro(null);
      if (n !== deal.value) onUpdate({ value: n }, `Valor alterado para ${formatBRL(n)}`);
    },
  );

  return (
    <div className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-2 border-b border-line-2 pb-4">
        <h3 className="text-base font-semibold text-ink">Fase atual</h3>
        {stage && <StageChip stage={stage} />}
        <span className="text-ink-2" title="Configurações da fase (em Configurações › Funis)">
          <IconSettings size={16} />
        </span>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(`${location.origin}${location.pathname}?card=${deal.id}`)
              .then(() => setCopied(true));
          }}
          className="ml-auto flex items-center gap-1.5 rounded px-1.5 py-1 text-[13px] text-ink hover:bg-chip"
        >
          <IconLink size={16} className="text-ink-2" />
          {copied ? "Link copiado" : "Compartilhar"}
        </button>
      </div>

      {deal.handoff?.ativo && (
        <div className="mt-4 rounded-lg border border-[color-mix(in_srgb,var(--color-team)_35%,white)] bg-[color-mix(in_srgb,var(--color-team)_7%,white)] px-4 py-3 text-[13px]">
          <p className="font-medium text-[#9a520a]">Handoff → {deal.handoff.destino}</p>
          <p className="mt-0.5 text-ink">{deal.handoff.motivo}</p>
        </div>
      )}
      {deal.aiHandling && (
        <div className="mt-4 flex items-start gap-2 rounded-lg bg-[color-mix(in_srgb,var(--color-ana)_8%,white)] px-4 py-3 text-[13px] text-ink">
          <IconSparkles size={16} className="mt-0.5 shrink-0 text-ana" />
          Ana está atendendo este lead. O card segue sozinho conforme a conversa avança.
        </div>
      )}
      {deal.preReserva && deal.contactId && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-line-2 bg-white px-4 py-3 text-[13px] text-ink">
          <IconCalendar size={16} className="mt-0.5 shrink-0 text-ink-2" />
          <p className="min-w-0 flex-1">
            Pedido da Ana: {deal.preReserva}
            {" · "}
            <Link
              to="/agenda"
              search={{ novo: true, contactId: deal.contactId, dealId: deal.id }}
              className="font-medium text-primary hover:underline"
            >
              Criar agendamento
            </Link>
          </p>
        </div>
      )}

      <fieldset disabled={locked} className="mt-5 flex min-w-0 flex-col gap-5 disabled:opacity-60">
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-ink">Procedimento</span>
          <input className={inputClass} placeholder="Digite aqui ..." {...procedimento} />
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-ink">Unidade</span>
          <select
            className={selectClass}
            value={deal.fields.unidade ?? ""}
            onChange={(e) => setField({ unidade: e.currentTarget.value || undefined }, "Unidade")}
          >
            <option value="">Escolha uma opção</option>
            {unidades.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 flex items-center gap-1.5 text-sm font-medium text-ink">
            <IconThermo size={14} className="text-ink-2" />
            Temperatura
          </legend>
          <div className="flex gap-2">
            {TEMPERATURAS.map((t) => {
              const on = deal.fields.temperatura === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setField({ temperatura: on ? undefined : t.value }, "Temperatura")}
                  className={`h-8 rounded-full border px-3 text-[13px] transition-colors ${on ? "border-primary bg-primary text-white" : "border-line text-ink hover:bg-paper"}`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </fieldset>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-ink">Valor (R$)</span>
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="0,00"
            aria-invalid={valorErro !== null}
            {...valor}
          />
          {valorErro && <span className="text-xs text-danger">{valorErro}</span>}
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-ink">Observações</span>
          <textarea
            className={`${inputClass} h-24 resize-y py-2`}
            placeholder="Digite aqui ..."
            {...observacoes}
          />
        </label>
      </fieldset>
    </div>
  );
}

export function DealModal({
  deal,
  pipeline,
  members,
  unidades,
  onClose,
  onMove,
  onUpdate,
  onUpdateContact,
  lock = null,
}: {
  deal: Deal;
  pipeline: Pipeline;
  members: Member[];
  unidades: string[];
  onClose: () => void;
  onMove: (stageId: string) => void;
  onUpdate: (patch: UpdatePatch, text?: string) => void;
  onUpdateContact: (patch: ContactEdit) => void;
  /** quem vê não edita este card: dica e, no card sem responsável, "Ficar como responsável" */
  lock?: { hint: string; onClaim?: () => void } | null;
}) {
  const titulo = useInlineDraft(deal.title, (title) => onUpdate({ title }, "Título alterado"), {
    required: true,
  });
  const [tab, setTab] = useState<"historico" | "fase">("fase");
  const [moveOpen, setMoveOpen] = useState(false);
  const [newTag, setNewTag] = useState("");
  useEscape(() => {
    if (!moveOpen) onClose();
  });
  const assignee = members.find((m) => m.id === deal.assignedTo);

  return (
    <div className="fixed inset-0 z-50 flex md:items-stretch md:justify-center md:p-6">
      <button
        type="button"
        aria-label="Fechar card"
        onClick={onClose}
        className="absolute inset-0 hidden bg-[rgba(20,38,43,0.45)] md:block"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="deal-title"
        className="relative flex h-full w-full flex-col overflow-hidden bg-white md:max-w-[1120px] md:rounded-lg md:shadow-2xl"
      >
        <header className="shrink-0 px-5 pt-3">
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="Voltar"
              onClick={onClose}
              className="flex size-8 items-center justify-center rounded text-ink-2 hover:bg-chip md:hidden"
            >
              <IconArrowLeft size={18} />
            </button>
            <span className="hidden md:block" />
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Mais ações"
                className="flex size-8 items-center justify-center rounded-full text-ink-2 hover:bg-chip"
              >
                <IconMore size={18} />
              </button>
              <button
                type="button"
                aria-label="Fechar card"
                onClick={onClose}
                className="hidden size-8 items-center justify-center rounded text-ink-2 hover:bg-chip md:flex"
              >
                <IconX size={18} />
              </button>
            </div>
          </div>
          <h2 id="deal-title" className="mt-2">
            <input
              aria-label="Título do card"
              autoComplete="off"
              readOnly={Boolean(lock)}
              className="-mx-1.5 h-9 w-[calc(100%+12px)] rounded border border-transparent bg-transparent px-1.5 text-xl font-bold leading-7 text-ink outline-none transition-colors hover:border-line focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15"
              {...titulo}
            />
          </h2>
          {lock && (
            <p
              role="note"
              className="mt-3 flex flex-wrap items-center gap-x-2 rounded border border-warn-bg bg-warn-bg px-3 py-2 text-[13px] text-warn"
            >
              {lock.hint}
              {lock.onClaim && (
                <button type="button" onClick={lock.onClaim} className="font-medium underline">
                  Ficar como responsável
                </button>
              )}
            </p>
          )}
          <fieldset
            disabled={Boolean(lock)}
            className="mt-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 disabled:opacity-60"
          >
            <HeaderAction
              icon={<IconUserPlus size={16} />}
              label={assignee ? assignee.name : "Adicionar responsável"}
            >
              {(close) => (
                <ul className="flex flex-col">
                  {[{ id: "", name: "Sem responsável" }, ...members].map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdate(
                            { assignedTo: m.id || null },
                            m.id ? `Responsável: ${m.name}` : "Responsável removido",
                          );
                          close();
                        }}
                        className={`w-full rounded px-2 py-1.5 text-left text-[13px] hover:bg-paper ${(deal.assignedTo ?? "") === m.id ? "font-semibold text-primary" : "text-ink"}`}
                      >
                        {m.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </HeaderAction>
            <HeaderAction
              icon={<IconCalendar size={16} />}
              label={deal.dueAt ? `Vence ${formatShortDate(deal.dueAt)}` : "Vencimento"}
            >
              {(close) => (
                <label className="flex flex-col gap-2 text-[13px]">
                  <span className="font-medium">Data de vencimento</span>
                  <input
                    type="date"
                    className={inputClass}
                    defaultValue={deal.dueAt?.slice(0, 10) ?? ""}
                    onChange={(e) => {
                      const v = e.currentTarget.value;
                      onUpdate(
                        { dueAt: v ? new Date(`${v}T18:00:00-03:00`).toISOString() : null },
                        v ? "Vencimento definido" : "Vencimento removido",
                      );
                      close();
                    }}
                  />
                </label>
              )}
            </HeaderAction>
            <HeaderAction
              icon={<IconTag size={16} />}
              label={deal.tags.length ? `${deal.tags.length} etiqueta(s)` : "Adicionar etiquetas"}
            >
              {() => (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap gap-1">
                    {deal.tags.map((t) => (
                      <button
                        key={t}
                        type="button"
                        title="Remover etiqueta"
                        onClick={() => onUpdate({ tags: deal.tags.filter((x) => x !== t) })}
                        className="flex items-center gap-1 rounded bg-chip px-1.5 py-0.5 text-xs hover:bg-line"
                      >
                        {t}
                        <IconX size={12} />
                      </button>
                    ))}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const t = newTag.trim();
                      if (t && !deal.tags.includes(t))
                        onUpdate({ tags: [...deal.tags, t] }, `Etiqueta ${t} adicionada`);
                      setNewTag("");
                    }}
                  >
                    <input
                      className={inputClass}
                      placeholder="Nova etiqueta e Enter"
                      value={newTag}
                      onChange={(e) => setNewTag(e.currentTarget.value)}
                    />
                  </form>
                </div>
              )}
            </HeaderAction>
            {deal.aiHandling && <Chip tone="ana">Ana atendendo</Chip>}
          </fieldset>
        </header>

        <div className="mt-3 border-b border-line lg:hidden" />
        <div
          role="tablist"
          aria-label="Seções do card"
          className="grid shrink-0 grid-cols-2 px-5 lg:hidden"
        >
          {(
            [
              ["historico", "Histórico"],
              ["fase", "Fase atual"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`h-12 border-b-2 text-sm transition-colors ${tab === key ? "border-ink font-medium text-ink" : "border-transparent text-ink-2 hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mt-0 min-h-0 flex-1 border-line lg:mt-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_300px] lg:border-t">
          <section
            aria-label="Histórico"
            className={`h-full overflow-y-auto pb-24 lg:block lg:border-r lg:border-line lg:bg-[#fcfbf8] lg:pb-6 ${tab === "historico" ? "block" : "hidden"}`}
          >
            <HistoryPane
              deal={deal}
              pipeline={pipeline}
              members={members}
              onUpdate={onUpdate}
              onUpdateContact={onUpdateContact}
              locked={Boolean(lock)}
            />
          </section>
          <section
            aria-label="Fase atual"
            className={`h-full overflow-y-auto pb-24 lg:block lg:pb-6 ${tab === "fase" ? "block" : "hidden"}`}
          >
            <CurrentPhasePane
              key={deal.id}
              deal={deal}
              pipeline={pipeline}
              unidades={unidades}
              locked={Boolean(lock)}
              onUpdate={onUpdate}
            />
          </section>
          <aside
            aria-label="Mover card para fase"
            className="hidden h-full overflow-y-auto border-l border-line bg-[#fcfbf8] px-5 py-4 lg:block"
          >
            <h3 className="mb-5 text-base font-semibold text-ink">Mover card para fase</h3>
            <fieldset disabled={Boolean(lock)} className="min-w-0 disabled:opacity-60">
              <MoveStageList stages={pipeline.stages} currentId={deal.stageId} onMove={onMove} />
            </fieldset>
          </aside>
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 p-4 lg:hidden">
          <button
            type="button"
            disabled={Boolean(lock)}
            onClick={() => setMoveOpen(true)}
            className="pointer-events-auto h-12 w-full rounded-full bg-primary text-base font-semibold text-white shadow-[0_6px_16px_rgba(14,110,99,0.28)] transition-colors outline-none hover:bg-primary-hover focus-visible:ring-4 focus-visible:ring-primary/25"
          >
            Mover para fase
          </button>
        </div>
      </div>

      {moveOpen && (
        <MoveStageDialog
          stages={pipeline.stages}
          currentId={deal.stageId}
          onMove={onMove}
          onClose={() => setMoveOpen(false)}
        />
      )}
    </div>
  );
}
