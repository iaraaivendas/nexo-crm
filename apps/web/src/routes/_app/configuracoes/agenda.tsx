import { createFileRoute } from "@tanstack/react-router";
import { MapPin, Plus } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { hoursSummary } from "../../../components/agenda/calendar-model.ts";
import { defaultHours } from "../../../components/config/hours.ts";
import { LocationEditor } from "../../../components/config/location-editor.tsx";
import { CfgCard } from "../../../components/config/parts.tsx";
import { EmptyState, ErrorState, errorMessage } from "../../../components/states.tsx";
import { Accordion } from "../../../components/ui/accordion.tsx";
import { Button } from "../../../components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../../../components/ui/dialog.tsx";
import { Input } from "../../../components/ui/input.tsx";
import { Field } from "../../../components/ui/label.tsx";
import { SkeletonLines } from "../../../components/ui/reveal.tsx";
import { toast } from "../../../components/ui/toast.tsx";
import { useLocations, useSaveLocation } from "../../../features/agenda/api.ts";
import { validationIssues } from "../../../lib/api.ts";
import { countLabel } from "../../../lib/format.ts";

export const Route = createFileRoute("/_app/configuracoes/agenda")({
  component: AgendaConfigPage,
});

function AgendaConfigPage() {
  const locations = useLocations();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = locations.data ?? [];

  return (
    <div className="cfg-stack">
      <CfgCard
        labelledBy="cfg-unidades"
        title="Unidades e horários"
        description={
          list.length
            ? `${countLabel(list.length, "unidade", "unidades")}. Agendamento fora destes horários pede confirmação.`
            : "Agendamento fora destes horários pede confirmação."
        }
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" />
            Nova unidade
          </Button>
        }
      >
        {locations.isError ? (
          <ErrorState error={locations.error} onRetry={() => void locations.refetch()} />
        ) : locations.isLoading ? (
          <SkeletonLines rows={3} height={44} />
        ) : list.length ? (
          <div className="cfg-accs">
            {list.map((l, i) => (
              <Accordion
                key={l.id}
                bare
                level={3}
                defaultOpen={openId ? openId === l.id : i === 0}
                title={l.name}
                meta={hoursSummary(l)}
              >
                <LocationEditor location={l} />
              </Accordion>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={MapPin}
            title="Nenhuma unidade ainda"
            text="Crie a primeira unidade para a agenda saber onde e quando cada atendimento acontece."
          />
        )}
      </CfgCard>
      <NewLocationDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(id) => setOpenId(id)}
      />
    </div>
  );
}

function NewLocationDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: (id: string) => void;
}) {
  const id = useId();
  const save = useSaveLocation();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);

  const close = (v: boolean) => {
    if (!v) {
      setName("");
      setAddress("");
      setError(null);
    }
    onOpenChange(v);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = name.trim();
    if (!value) return setError("Dê um nome à unidade.");
    save.mutate(
      { name: value, address: address.trim() || null, openingHours: defaultHours() },
      {
        onSuccess: (l) => {
          toast(`Unidade ${l.name} criada. Ajuste os horários se precisar.`);
          close(false);
          onCreated(l.id);
        },
        onError: (err) => setError(validationIssues(err).name ?? errorMessage(err)),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        title="Nova unidade"
        description="Ela começa aberta de segunda a sexta, das 9h às 18h. Depois você ajusta."
        initialFocus="input"
      >
        <form className="form-stack" onSubmit={submit} noValidate>
          <Field label="Nome" htmlFor={`${id}-nome`} error={error}>
            <Input
              id={`${id}-nome`}
              value={name}
              placeholder="Ex.: Centro"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${id}-nome-erro` : undefined}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
            />
          </Field>
          <Field label="Endereço (opcional)" htmlFor={`${id}-end`}>
            <Input
              id={`${id}-end`}
              value={address}
              placeholder="Rua, número, bairro"
              onChange={(e) => setAddress(e.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button onClick={() => close(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={save.isPending}>
              Criar unidade
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
