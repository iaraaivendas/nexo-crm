import { type ReactNode, useState } from "react";
import { IconKanban, IconX } from "../icons.tsx";
import {
  type CreateDealData,
  type CreateDealInput,
  validateCreateDeal,
} from "./create-deal-schema.ts";
import { maskPhoneInput } from "./format.ts";
import { inputClass, useEscape } from "./parts.tsx";
import type { Member, Pipeline } from "./types.ts";

const selectBg =
  "appearance-none bg-[url(\"data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='16'%20height='16'%20fill='none'%20stroke='%2356676a'%20stroke-width='1.75'%20viewBox='0%200%2024%2024'%3E%3Cpath%20d='m6%209%206%206%206-6'/%3E%3C/svg%3E\")] bg-[position:right_12px_center] bg-no-repeat pr-9";

function Field({
  label,
  required,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: o controle chega por `children` (input, select ou textarea).
    <label className="flex flex-col gap-2">
      <span className="text-sm font-medium text-ink">
        {required && "* "}
        {label}
      </span>
      {children}
      {error && <span className="text-xs text-danger">{error}</span>}
    </label>
  );
}

export function CreateDealForm({
  pipeline,
  members,
  initialStageId,
  onCancel,
  onCreate,
}: {
  pipeline: Pipeline;
  members: Member[];
  initialStageId: string;
  onCancel: () => void;
  onCreate: (data: CreateDealData) => void;
}) {
  const [values, setValues] = useState<CreateDealInput>({
    title: "",
    contactName: "",
    phone: "",
    stageId: initialStageId,
    value: "",
    assignedTo: "",
    procedimento: "",
    observacoes: "",
  });
  const [errors, setErrors] = useState<Partial<Record<keyof CreateDealInput, string>>>({});
  const [titleTouched, setTitleTouched] = useState(false);
  useEscape(onCancel);

  const set = (key: keyof CreateDealInput) => (e: { currentTarget: { value: string } }) => {
    const v = e.currentTarget.value;
    setValues((prev) => {
      const next = { ...prev, [key]: key === "phone" ? maskPhoneInput(v) : v };
      // Como no Pipefy, o título acompanha o nome até ser editado à mão.
      if (key === "contactName" && !titleTouched) next.title = v;
      return next;
    });
    if (key === "title") setTitleTouched(true);
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  return (
    <div className="fixed inset-0 z-50 flex md:items-center md:justify-center md:p-6">
      <button
        type="button"
        aria-label="Fechar formulário"
        onClick={onCancel}
        className="absolute inset-0 hidden bg-[rgba(20,38,43,0.45)] md:block"
      />
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-title"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const r = validateCreateDeal(values);
          if (r.ok) onCreate(r.data);
          else setErrors(r.errors);
        }}
        className="relative flex h-full w-full flex-col bg-white md:h-auto md:max-h-[90dvh] md:max-w-[560px] md:rounded-lg md:shadow-2xl"
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-line-2 px-6 py-4">
          <span className="flex size-8 items-center justify-center rounded bg-[color-mix(in_srgb,var(--color-primary)_12%,white)] text-primary">
            <IconKanban size={18} />
          </span>
          <h2 id="create-title" className="min-w-0 flex-1 truncate text-lg font-semibold text-ink">
            {pipeline.name}
          </h2>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onCancel}
            className="flex size-8 items-center justify-center rounded text-ink-2 hover:bg-chip"
          >
            <IconX size={18} />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
          <Field label="Nome do contato" required error={errors.contactName}>
            <input
              className={inputClass}
              placeholder="Digite aqui ..."
              value={values.contactName}
              onChange={set("contactName")}
              aria-invalid={!!errors.contactName}
            />
          </Field>
          <Field label="Telefone" required error={errors.phone}>
            <span className="flex gap-2">
              <span
                className="flex h-10 w-[72px] shrink-0 items-center justify-center rounded border border-line bg-paper text-sm"
                title="Brasil (+55)"
              >
                🇧🇷 <span className="ml-1 text-ink-2">+55</span>
              </span>
              <input
                className={inputClass}
                inputMode="tel"
                placeholder="(99) 99999-9999"
                value={values.phone}
                onChange={set("phone")}
                aria-invalid={!!errors.phone}
              />
            </span>
          </Field>
          <Field label="Título do card" required error={errors.title}>
            <input
              className={inputClass}
              placeholder="Digite aqui ..."
              value={values.title}
              onChange={set("title")}
              aria-invalid={!!errors.title}
            />
          </Field>
          <Field label="Fase" required error={errors.stageId}>
            <select
              className={`${inputClass} ${selectBg}`}
              value={values.stageId}
              onChange={set("stageId")}
            >
              {pipeline.stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Responsável">
            <select
              className={`${inputClass} ${selectBg}`}
              value={values.assignedTo}
              onChange={set("assignedTo")}
            >
              <option value="">Escolha uma opção</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Valor (R$)" error={errors.value}>
            <input
              className={inputClass}
              inputMode="decimal"
              placeholder="0,00"
              value={values.value}
              onChange={set("value")}
              aria-invalid={!!errors.value}
            />
          </Field>
          <Field label="Procedimento">
            <input
              className={inputClass}
              placeholder="Digite aqui ..."
              value={values.procedimento}
              onChange={set("procedimento")}
            />
          </Field>
          <Field label="Observações">
            <textarea
              className={`${inputClass} h-24 resize-y py-2`}
              placeholder="Digite aqui ..."
              value={values.observacoes}
              onChange={set("observacoes")}
            />
          </Field>
        </div>

        <footer className="shrink-0 px-6 pt-2 pb-5">
          <button
            type="submit"
            className="h-10 w-full rounded-full bg-primary text-sm font-medium text-white transition-colors hover:bg-primary-hover"
          >
            Criar novo card
          </button>
        </footer>
      </form>
    </div>
  );
}
