import { Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { useDeleteLocation, useSaveLocation } from "../../features/agenda/api.ts";
import type { Location, TimeRange } from "../../features/agenda/types.ts";
import { apiErrorCode, validationIssues } from "../../lib/api.ts";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { Switch } from "../ui/switch.tsx";
import { toast } from "../ui/toast.tsx";
import {
  cleanHours,
  DAY_ORDER,
  type Hours,
  hoursError,
  nextRange,
  WEEKDAY_LONG,
  type WeekdayKey,
} from "./hours.ts";

/** Nome, endereço e horário semanal de uma unidade, com intervalos por dia. */
export function LocationEditor({ location }: { location: Location }) {
  const id = useId();
  const save = useSaveLocation();
  const remove = useDeleteLocation();
  const [name, setName] = useState(location.name);
  const [address, setAddress] = useState(location.address ?? "");
  const [hours, setHours] = useState<Hours>(location.openingHours);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const dirty =
    name !== location.name ||
    address !== (location.address ?? "") ||
    JSON.stringify(cleanHours(hours)) !== JSON.stringify(cleanHours(location.openingHours));

  const setDay = (d: WeekdayKey, ranges: TimeRange[]) => {
    setError(null);
    setHours((h) => ({ ...h, [d]: ranges }));
  };

  const reset = () => {
    setName(location.name);
    setAddress(location.address ?? "");
    setHours(location.openingHours);
    setError(null);
    setNameError(null);
  };

  const submit = () => {
    if (!name.trim()) return setNameError("Dê um nome à unidade.");
    const problem = hoursError(hours);
    if (problem) return setError(problem);
    save.mutate(
      {
        id: location.id,
        name: name.trim(),
        address: address.trim() || null,
        openingHours: cleanHours(hours),
      },
      {
        onSuccess: (l) => toast(`Unidade ${l.name} salva.`),
        onError: (e) => {
          const issues = validationIssues(e);
          if (issues.name) setNameError(issues.name);
          else setError(issues.openingHours ?? errorMessage(e));
        },
      },
    );
  };

  return (
    <div className="loc-edit">
      <div className="form-row">
        <Field label="Nome" htmlFor={`${id}-nome`} error={nameError}>
          <Input
            id={`${id}-nome`}
            value={name}
            aria-invalid={Boolean(nameError)}
            aria-describedby={nameError ? `${id}-nome-erro` : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setNameError(null);
            }}
          />
        </Field>
        <Field label="Endereço" htmlFor={`${id}-end`} hint="Aparece no lembrete do agendamento.">
          <Input
            id={`${id}-end`}
            value={address}
            placeholder="Rua, número, bairro"
            onChange={(e) => setAddress(e.target.value)}
          />
        </Field>
      </div>

      <fieldset className="hours">
        <legend className="field-label">Horário de atendimento</legend>
        {DAY_ORDER.map((d) => {
          const ranges = hours[d] ?? [];
          const open = ranges.length > 0;
          const day = WEEKDAY_LONG[d];
          return (
            <div key={d} className="hrow" data-open={open}>
              <span className="hrow-day">{day}</span>
              <Switch
                label={`${day}: aberta`}
                checked={open}
                onCheckedChange={(v) => setDay(d, v ? [nextRange([])] : [])}
              />
              <div className="hrow-ranges">
                {open ? (
                  ranges.map((r, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: intervalos não têm id; a posição é a identidade
                    <span key={i} className="hrange">
                      <Input
                        type="time"
                        step={900}
                        className="hrange-time"
                        value={r.start}
                        aria-label={`${day}, intervalo ${i + 1}: abre às`}
                        onChange={(e) =>
                          setDay(
                            d,
                            ranges.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)),
                          )
                        }
                      />
                      <span className="muted" aria-hidden="true">
                        às
                      </span>
                      <Input
                        type="time"
                        step={900}
                        className="hrange-time"
                        value={r.end}
                        aria-label={`${day}, intervalo ${i + 1}: fecha às`}
                        onChange={(e) =>
                          setDay(
                            d,
                            ranges.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)),
                          )
                        }
                      />
                      {ranges.length > 1 ? (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Tirar o intervalo ${r.start}–${r.end} de ${day.toLowerCase()}`}
                          onClick={() =>
                            setDay(
                              d,
                              ranges.filter((_, j) => j !== i),
                            )
                          }
                        >
                          <X aria-hidden="true" />
                        </Button>
                      ) : null}
                    </span>
                  ))
                ) : (
                  <span className="muted hrow-closed">Fechada</span>
                )}
                {open && ranges.length < 3 ? (
                  <button
                    type="button"
                    className="link link--sm hrow-add"
                    onClick={() => setDay(d, [...ranges, nextRange(ranges)])}
                  >
                    <Plus aria-hidden="true" />
                    Intervalo
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </fieldset>

      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="loc-foot">
        <Button variant="ghost" className="btn--danger" onClick={() => setDeleting(true)}>
          Excluir unidade
        </Button>
        <span className="stage-spacer" />
        {dirty ? (
          <Button variant="ghost" onClick={reset}>
            Descartar
          </Button>
        ) : null}
        <Button variant="primary" disabled={!dirty || save.isPending} onClick={submit}>
          Salvar unidade
        </Button>
      </div>

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent
          title={`Excluir ${location.name}?`}
          description="Os agendamentos antigos continuam no histórico. Unidade com agendamento marcado daqui pra frente não pode ser excluída."
        >
          <DialogFooter>
            <Button onClick={() => setDeleting(false)}>Cancelar</Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate(location.id, {
                  onSuccess: () => {
                    setDeleting(false);
                    toast(`Unidade ${location.name} excluída.`);
                  },
                  onError: (e) => {
                    setDeleting(false);
                    toast.error(
                      apiErrorCode(e) === "location_in_use"
                        ? `${location.name} tem agendamentos marcados. Mude a unidade deles ou cancele antes de excluir.`
                        : errorMessage(e),
                    );
                  },
                })
              }
            >
              Excluir unidade
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
