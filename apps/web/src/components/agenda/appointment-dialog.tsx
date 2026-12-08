import { Link } from "@tanstack/react-router";
import { AlertTriangle, Check, CloudOff, RefreshCw, Sparkles } from "lucide-react";
import { type FormEvent, useId, useMemo, useRef, useState } from "react";
import { useLocations, useSaveAppointment } from "../../features/agenda/api.ts";
import { STATUS_LABEL } from "../../features/agenda/status.ts";
import type {
  Appointment,
  AppointmentInput,
  AppointmentStatus,
  TimeRange,
} from "../../features/agenda/types.ts";
import { useContact } from "../../features/contacts/api.ts";
import { useDeal } from "../../features/deals/api.ts";
import { useMembers } from "../../features/members/api.ts";
import { ApiError, apiErrorCode } from "../../lib/api.ts";
import { addDays, type DayKey, isDayKey, todayKey, zonedIso } from "../../lib/dates.ts";
import { dayKey, firstName, formatPhone, formatTime, zonedParts } from "../../lib/format.ts";
import { cn } from "../../lib/utils.ts";
import { Avatar } from "../avatar.tsx";
import { ContactPicker } from "../contact-picker.tsx";
import { formErrors } from "../states.tsx";

/** Campos com erro próprio no formulário; os demais aparecem como erro geral. */
const SHOWN_ERRORS = ["contactId", "startsAt", "professionalId", "locationId", "subject"] as const;

import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";
import { Input, Select, Textarea } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { durationLabel, parsePreReserva, shortDay } from "./calendar-model.ts";

/** Valores iniciais de um agendamento novo (clique na grade, `?novo=1&contactId&dealId`). */
export interface AppointmentDraft {
  contactId?: string;
  dealId?: string;
  date?: DayKey;
  time?: string;
  professionalId?: string;
  locationId?: string;
}

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
/** Ordem do ciclo de vida, no formulário. */
const FORM_STATUSES: AppointmentStatus[] = [
  "pre_reservado",
  "confirmado",
  "realizado",
  "nao_compareceu",
  "cancelado",
];

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Criar (sem `appointment`) ou editar um agendamento. */
export function AppointmentDialog({
  open,
  onOpenChange,
  appointment,
  draft,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointment: Appointment | null;
  draft: AppointmentDraft;
  onSaved: (a: Appointment, created: boolean) => void;
}) {
  const title = appointment ? appointment.contact.name : "Novo agendamento";
  const description = appointment
    ? `${shortDay(dayKey(appointment.startsAt))} · ${formatTime(appointment.startsAt)}–${formatTime(
        appointment.endsAt,
      )} · ${appointment.location.name}`
    : "Escolha o contato, o horário e quem atende.";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={title}
        description={description}
        wide
        initialFocus={appointment ? undefined : "input:not([type=hidden])"}
      >
        <AppointmentForm
          appointment={appointment}
          draft={draft}
          onCancel={() => onOpenChange(false)}
          onSaved={onSaved}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Horário sugerido sem outra pista: a próxima hora cheia de hoje, ou amanhã às 9h depois das 18h. */
function defaultSlot(): { date: DayKey; time: string } {
  const today = todayKey();
  const h = zonedParts(Date.now()).hour + 1;
  if (h < 9) return { date: today, time: "09:00" };
  if (h <= 18) return { date: today, time: `${String(h).padStart(2, "0")}:00` };
  return { date: addDays(today, 1), time: "09:00" };
}

function AppointmentForm({
  appointment,
  draft,
  onCancel,
  onSaved,
}: {
  appointment: Appointment | null;
  draft: AppointmentDraft;
  onCancel: () => void;
  onSaved: (a: Appointment, created: boolean) => void;
}) {
  const id = useId();
  const editing = Boolean(appointment);
  const members = useMembers();
  const locations = useLocations();
  const save = useSaveAppointment();
  const timeRef = useRef<HTMLInputElement>(null);

  const [contactId, setContactId] = useState<string | null>(
    appointment?.contact.id ?? draft.contactId ?? null,
  );
  const [picking, setPicking] = useState(!contactId);
  const contact = useContact(editing ? null : contactId);
  // o card do rascunho só vale para o contato do rascunho; trocar de contato usa o card dele
  const draftDealId = contactId === draft.contactId ? draft.dealId : undefined;
  const deal = useDeal(editing ? null : (draftDealId ?? contact.data?.deal?.id));

  // sugestões do card e do pedido da Ana (só valem enquanto a pessoa não mexe no campo)
  const pre = editing
    ? null
    : ((deal.data?.fields.pre_reserva as string | undefined) ??
      contact.data?.ai?.preReserva ??
      null);
  const parsed = useMemo(
    () => (pre ? parsePreReserva(pre, todayKey(), locations.data ?? []) : {}),
    [pre, locations.data],
  );
  const procedure =
    (deal.data?.fields.procedimento as string | undefined) ?? contact.data?.ai?.procedimento ?? "";
  const unitName = (deal.data?.fields.unidade as string | undefined) ?? contact.data?.ai?.unidade;
  const unitId = unitName
    ? locations.data?.find((l) => norm(l.name) === norm(unitName))?.id
    : undefined;

  const [date, setDate] = useState<string | undefined>(
    appointment ? dayKey(appointment.startsAt) : draft.date,
  );
  const [time, setTime] = useState<string | undefined>(
    appointment ? formatTime(appointment.startsAt) : draft.time,
  );
  const [duration, setDuration] = useState(appointment?.durationMin ?? 60);
  const [professionalId, setProfessionalId] = useState(
    appointment?.professional.id ?? draft.professionalId ?? "",
  );
  const [locationId, setLocationId] = useState<string | undefined>(
    appointment?.location.id ?? draft.locationId,
  );
  const [subject, setSubject] = useState<string | undefined>(appointment?.subject);
  const [notes, setNotes] = useState(appointment?.notes ?? "");
  const [status, setStatus] = useState<AppointmentStatus | undefined>(appointment?.status);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [outside, setOutside] = useState<TimeRange[] | null>(null);

  const slot = defaultSlot();
  const dateV = date ?? parsed.date ?? slot.date;
  const timeV = time ?? parsed.time ?? (dateV === slot.date ? slot.time : "09:00");
  const onlyLocation = locations.data?.length === 1 ? locations.data[0]?.id : undefined;
  const locV = locationId ?? parsed.locationId ?? unitId ?? onlyLocation ?? "";
  const subjectV = subject ?? procedure;
  const statusV = status ?? (pre ? "pre_reservado" : "confirmado");
  const pros = (members.data ?? []).filter((m) => m.active || m.userId === professionalId);
  const locName = locations.data?.find((l) => l.id === locV)?.name ?? "a unidade";

  // mudar dia, hora, duração ou unidade desfaz o aviso de fora do horário
  const touchTime =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setOutside(null);
    };

  const submit = (e: FormEvent | null, confirmOutsideHours = false) => {
    e?.preventDefault();
    const next: Record<string, string> = {};
    if (!contactId) next.contactId = "Escolha o contato.";
    if (!isDayKey(dateV)) next.startsAt = "Informe a data.";
    if (!/^\d{2}:\d{2}$/.test(timeV)) next.startsAt = "Informe a hora.";
    if (!professionalId) next.professionalId = "Escolha quem atende.";
    if (!locV) next.locationId = "Escolha a unidade.";
    if (!subjectV.trim()) next.subject = "Informe o procedimento ou assunto.";
    setErrors(next);
    if (Object.keys(next).length || !contactId) return;

    const full: AppointmentInput = {
      contactId,
      dealId: draftDealId ?? contact.data?.deal?.id ?? null,
      professionalId,
      locationId: locV,
      startsAt: zonedIso(dateV, timeV),
      durationMin: duration,
      subject: subjectV.trim(),
      notes: notes.trim() || null,
      status: statusV,
    };
    let input: Partial<AppointmentInput> & { id?: string } = full;
    if (appointment) {
      // no PATCH vai só o que mudou: trocar o estado não repete o aviso de horário
      const patch: Partial<AppointmentInput> & { id: string } = { id: appointment.id };
      if (full.startsAt !== new Date(appointment.startsAt).toISOString())
        patch.startsAt = full.startsAt;
      if (full.durationMin !== appointment.durationMin) patch.durationMin = full.durationMin;
      if (full.professionalId !== appointment.professional.id)
        patch.professionalId = full.professionalId;
      if (full.locationId !== appointment.location.id) patch.locationId = full.locationId;
      if (full.subject !== appointment.subject) patch.subject = full.subject;
      if (full.notes !== appointment.notes) patch.notes = full.notes;
      if (full.status !== appointment.status) patch.status = full.status;
      if (Object.keys(patch).length === 1) {
        onCancel();
        return;
      }
      input = patch;
    }
    if (confirmOutsideHours) input.confirmOutsideHours = true;
    save.mutate(input, {
      onSuccess: (a) => onSaved(a, !appointment),
      onError: (err) => {
        if (apiErrorCode(err) === "fora_do_horario") {
          const body = err instanceof ApiError ? (err.body as { openingHours?: TimeRange[] }) : {};
          setOutside(Array.isArray(body.openingHours) ? body.openingHours : []);
          return;
        }
        setErrors(formErrors(err, SHOWN_ERRORS));
      },
    });
  };

  const chosen = contact.data ?? (appointment ? appointment.contact : null);

  return (
    <form className="form-stack" onSubmit={(e) => submit(e)} noValidate>
      {appointment ? (
        <>
          <div className="appt-who">
            <Avatar name={appointment.contact.name} size={36} />
            <span className="appt-who-main">
              <strong className="ellipsis">{appointment.contact.name}</strong>
              <span className="mono muted">{formatPhone(appointment.contact.phone)}</span>
            </span>
            <Link
              to="/contatos/$id"
              params={{ id: appointment.contact.id }}
              className="link link--sm"
            >
              Abrir ficha
            </Link>
          </div>
          <SyncLine appointment={appointment} />
        </>
      ) : picking || !contactId ? (
        <div className="form-stack appt-pick">
          <ContactPicker
            value={contactId}
            onPick={(c) => {
              setContactId(c.id);
              setPicking(false);
              setErrors((x) => ({ ...x, contactId: "" }));
            }}
          />
          {errors.contactId ? (
            <p className="field-error" role="alert">
              {errors.contactId}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="appt-who">
          <Avatar name={chosen?.name ?? "?"} size={36} />
          <span className="appt-who-main">
            <strong className="ellipsis">{chosen?.name ?? "Carregando contato…"}</strong>
            <span className="mono muted">{chosen ? formatPhone(chosen.phone) : " "}</span>
          </span>
          <Button size="sm" variant="ghost" onClick={() => setPicking(true)}>
            Trocar contato
          </Button>
        </div>
      )}

      {pre ? (
        <p className="notice appt-pre">
          <Sparkles aria-hidden="true" />
          <span>
            Pedido da Ana: <strong>{pre}</strong>. Data, hora e unidade já vêm sugeridas.
          </span>
        </p>
      ) : null}

      <div className="form-row form-row--3">
        <Field label="Data" htmlFor={`${id}-data`} error={errors.startsAt}>
          <Input
            id={`${id}-data`}
            type="date"
            value={dateV}
            onChange={(e) => touchTime(setDate)(e.target.value)}
            required
          />
        </Field>
        <Field label="Hora" htmlFor={`${id}-hora`}>
          <Input
            ref={timeRef}
            id={`${id}-hora`}
            type="time"
            step={900}
            value={timeV}
            onChange={(e) => touchTime(setTime)(e.target.value)}
            required
          />
        </Field>
        <Field label="Duração" htmlFor={`${id}-duracao`}>
          <Select
            id={`${id}-duracao`}
            value={duration}
            onChange={(e) => touchTime(setDuration)(Number(e.target.value))}
          >
            {[...new Set([...DURATIONS, duration])]
              .sort((a, b) => a - b)
              .map((d) => (
                <option key={d} value={d}>
                  {durationLabel(d)}
                </option>
              ))}
          </Select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Quem atende" htmlFor={`${id}-pro`} error={errors.professionalId}>
          <Select
            id={`${id}-pro`}
            value={professionalId}
            onChange={(e) => {
              setProfessionalId(e.target.value);
              setErrors((x) => ({ ...x, professionalId: "" }));
            }}
          >
            <option value="">Escolha…</option>
            {pros.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Unidade" htmlFor={`${id}-unidade`} error={errors.locationId}>
          <Select
            id={`${id}-unidade`}
            value={locV}
            onChange={(e) => touchTime(setLocationId)(e.target.value)}
          >
            <option value="">Escolha…</option>
            {(locations.data ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Procedimento ou assunto" htmlFor={`${id}-assunto`} error={errors.subject}>
        <Input
          id={`${id}-assunto`}
          value={subjectV}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Ex.: Avaliação facial"
          autoComplete="off"
        />
      </Field>
      <Field label="Observação" htmlFor={`${id}-obs`}>
        <Textarea
          id={`${id}-obs`}
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Opcional"
        />
      </Field>
      <fieldset className="appt-status">
        <legend className="field-label">Estado</legend>
        <div className="appt-status-list">
          {FORM_STATUSES.map((s) => (
            <label key={s} className={cn("appt-status-opt", `ev-${s}`)}>
              <input
                type="radio"
                className="sr-only"
                name={`${id}-estado`}
                value={s}
                checked={statusV === s}
                onChange={() => setStatus(s)}
              />
              <Check aria-hidden="true" className="appt-status-check" />
              {STATUS_LABEL[s]}
            </label>
          ))}
        </div>
      </fieldset>

      {outside ? (
        <div className="notice notice--warn appt-outside" role="alert">
          <AlertTriangle aria-hidden="true" />
          <span>
            <strong>Fora do horário de {locName}.</strong>{" "}
            {outside.length
              ? `Nesse dia a unidade abre ${outside
                  .map((r) => `das ${r.start} às ${r.end}`)
                  .join(" e ")}.`
              : "A unidade não abre nesse dia."}{" "}
            Dá para agendar mesmo assim.
          </span>
        </div>
      ) : null}
      {errors.form ? (
        <p className="field-error" role="alert">
          {errors.form}
        </p>
      ) : null}

      <DialogFooter>
        {outside ? (
          <>
            <Button
              type="button"
              onClick={() => {
                setOutside(null);
                timeRef.current?.focus();
              }}
            >
              Ajustar horário
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={save.isPending}
              onClick={() => submit(null, true)}
            >
              {editing ? "Salvar mesmo assim" : "Agendar mesmo assim"}
            </Button>
          </>
        ) : (
          <>
            <Button type="button" onClick={onCancel}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={save.isPending}>
              {editing ? "Salvar alterações" : "Criar agendamento"}
            </Button>
          </>
        )}
      </DialogFooter>
    </form>
  );
}

/** Estado do envio ao Google Calendar do profissional. */
function SyncLine({ appointment }: { appointment: Appointment }) {
  const pro = firstName(appointment.professional.name);
  const sync = appointment.sync;
  if (!sync)
    return (
      <p className="appt-sync">
        <CloudOff aria-hidden="true" />
        {pro} não conectou o Google Calendar; o agendamento fica só no Nexo.
      </p>
    );
  if (sync.status === "ok")
    return (
      <p className="appt-sync appt-sync--ok">
        <Check aria-hidden="true" />
        No Google Calendar de {pro}.
      </p>
    );
  if (sync.status === "pendente")
    return (
      <p className="appt-sync">
        <RefreshCw aria-hidden="true" />
        Enviando para o Google Calendar de {pro}…
      </p>
    );
  return (
    <p className="appt-sync appt-sync--err" role="status">
      <AlertTriangle aria-hidden="true" />
      Não chegou ao Google: {sync.error ?? "erro desconhecido"}. O envio é tentado de novo sozinho.
    </p>
  );
}
