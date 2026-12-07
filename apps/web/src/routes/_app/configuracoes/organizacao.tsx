import { PLAN_LABELS } from "@nexo/shared";
import { createFileRoute } from "@tanstack/react-router";
import { Check, ImageUp, Minus } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { CfgCard, UsageMeter } from "../../../components/config/parts.tsx";
import { BR_TIMEZONES } from "../../../components/config/timezones.ts";
import { ErrorState, errorMessage } from "../../../components/states.tsx";
import { Button } from "../../../components/ui/button.tsx";
import { Input, Select } from "../../../components/ui/input.tsx";
import { Field } from "../../../components/ui/label.tsx";
import { SkeletonLines } from "../../../components/ui/reveal.tsx";
import { toast } from "../../../components/ui/toast.tsx";
import { useConnections } from "../../../features/connections/api.ts";
import { useInvitations, useMembers } from "../../../features/members/api.ts";
import {
  useOrganization,
  useRemoveLogo,
  useUpdateOrganization,
  useUploadLogo,
} from "../../../features/org/api.ts";
import type { Organization } from "../../../features/org/types.ts";
import { usePipelines } from "../../../features/pipelines/api.ts";
import { validationIssues } from "../../../lib/api.ts";
import { initials } from "../../../lib/format.ts";

export const Route = createFileRoute("/_app/configuracoes/organizacao")({
  component: OrganizacaoPage,
});

const MAX_LOGO = 1024 * 1024;

function OrganizacaoPage() {
  const org = useOrganization();
  if (org.isError) return <ErrorState error={org.error} onRetry={() => void org.refetch()} />;
  if (!org.data)
    return (
      <div className="cfg-grid">
        <section className="card cfg-card">
          <SkeletonLines rows={4} height={36} />
        </section>
      </div>
    );
  return (
    <div className="cfg-grid">
      <div className="cfg-stack">
        <OrgForm org={org.data} />
        <LogoCard org={org.data} />
      </div>
      <PlanCard org={org.data} />
    </div>
  );
}

function OrgForm({ org }: { org: Organization }) {
  const id = useId();
  const update = useUpdateOrganization();
  const [name, setName] = useState(org.name);
  const [timezone, setTimezone] = useState(org.timezone);
  const [error, setError] = useState<string | null>(null);
  const dirty = name.trim() !== org.name || timezone !== org.timezone;
  const zones = BR_TIMEZONES.some((z) => z.id === org.timezone)
    ? BR_TIMEZONES
    : [{ id: org.timezone, label: org.timezone }, ...BR_TIMEZONES];

  useEffect(() => {
    setName(org.name);
    setTimezone(org.timezone);
  }, [org.name, org.timezone]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Dê um nome à organização.");
    update.mutate(
      { name: name.trim(), timezone },
      {
        onSuccess: () => toast("Organização salva."),
        onError: (err) => setError(validationIssues(err).name ?? errorMessage(err)),
      },
    );
  };

  return (
    <CfgCard labelledBy="cfg-org" title="Organização">
      <form className="form-stack" onSubmit={submit} noValidate>
        <Field label="Nome" htmlFor={`${id}-nome`} error={error}>
          <Input
            id={`${id}-nome`}
            value={name}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${id}-nome-erro` : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
        </Field>
        <Field
          label="Fuso horário"
          htmlFor={`${id}-fuso`}
          hint="Vale para a agenda, o painel e os horários das mensagens de todo o time."
        >
          <Select id={`${id}-fuso`} value={timezone} onChange={(e) => setTimezone(e.target.value)}>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.label}
              </option>
            ))}
          </Select>
        </Field>
        <div className="cfg-actions">
          {dirty ? (
            <Button
              variant="ghost"
              onClick={() => {
                setName(org.name);
                setTimezone(org.timezone);
                setError(null);
              }}
            >
              Descartar
            </Button>
          ) : null}
          <Button type="submit" variant="primary" disabled={!dirty || update.isPending}>
            Salvar alterações
          </Button>
        </div>
      </form>
    </CfgCard>
  );
}

function LogoCard({ org }: { org: Organization }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadLogo();
  const remove = useRemoveLogo();
  const [error, setError] = useState<string | null>(null);

  const pick = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!file.type.startsWith("image/")) return setError("Envie uma imagem PNG, JPG ou SVG.");
    if (file.size > MAX_LOGO) return setError("A imagem passa de 1 MB. Escolha uma menor.");
    upload.mutate(file, {
      onSuccess: () => toast("Logo atualizado."),
      onError: (e) => setError(validationIssues(e).file ?? errorMessage(e)),
    });
  };

  return (
    <CfgCard
      labelledBy="cfg-logo"
      title="Logo"
      description="Aparece no topo do menu. PNG, JPG ou SVG de até 1 MB, de preferência quadrado."
    >
      <div className="logo-row">
        <span className="logo-box">
          {org.logoUrl ? (
            <img src={org.logoUrl} alt={`Logo de ${org.name}`} />
          ) : (
            <span aria-hidden="true">{initials(org.name)}</span>
          )}
        </span>
        <div className="logo-actions">
          <input
            ref={input}
            id={`${id}-arquivo`}
            type="file"
            accept="image/png,image/jpeg,image/svg+xml,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Button disabled={upload.isPending} onClick={() => input.current?.click()}>
            <ImageUp aria-hidden="true" />
            {org.logoUrl ? "Trocar logo" : "Enviar logo"}
          </Button>
          {org.logoUrl ? (
            <Button
              variant="ghost"
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate(undefined, {
                  onSuccess: () => toast("Logo removido."),
                  onError: (e) => toast.error(errorMessage(e)),
                })
              }
            >
              Remover logo
            </Button>
          ) : null}
        </div>
      </div>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </CfgCard>
  );
}

function PlanCard({ org }: { org: Organization }) {
  const members = useMembers();
  const invites = useInvitations();
  const connections = useConnections();
  const pipelines = usePipelines();
  const l = org.limits;
  const people = (members.data?.filter((m) => m.active).length ?? 0) + (invites.data?.length ?? 0);
  const activePipelines = pipelines.data?.filter((p) => !p.archivedAt).length ?? 0;
  const features: { label: string; on: boolean }[] = [
    { label: "API de agentes (n8n e outros)", on: l.agentApi },
    { label: "Módulo de IA no funil", on: l.iaModule },
    { label: "Card automático em nova conversa", on: true },
  ];

  return (
    <CfgCard
      labelledBy="cfg-plano"
      className="plan-card"
      title={`Plano: ${PLAN_LABELS[org.plan]}`}
      description="Liberado pela I.Ara. Aqui você só acompanha o uso."
    >
      <div className="meters">
        <UsageMeter label="Pessoas (ativas e convites)" used={people} limit={l.users} />
        <UsageMeter
          label="Números de WhatsApp"
          used={connections.data?.length ?? 0}
          limit={l.whatsappConnections}
        />
        <UsageMeter label="Pipelines ativos" used={activePipelines} limit={l.pipelines} />
      </div>
      <ul className="plan-feats">
        <li className="plan-feat">
          <Check className="plan-feat-icon" aria-hidden="true" />
          <span>Até {l.stagesPerPipeline} etapas por pipeline</span>
        </li>
        {features.map((f) => (
          <li key={f.label} className={f.on ? "plan-feat" : "plan-feat is-off"}>
            {f.on ? (
              <Check className="plan-feat-icon" aria-hidden="true" />
            ) : (
              <Minus className="plan-feat-icon" aria-hidden="true" />
            )}
            <span>
              {f.label}
              <span className="sr-only">{f.on ? ": incluído" : ": fora do plano"}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="cfg-note muted">Para mudar o plano, fale com a I.Ara.</p>
    </CfgCard>
  );
}
