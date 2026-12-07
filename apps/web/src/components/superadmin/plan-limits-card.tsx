import { PLAN_LABELS, PLAN_LIMITS, type Plan } from "@nexo/shared";
import { type FormEvent, useEffect, useId, useState } from "react";
import { useUpdateOrganizationPlan } from "../../features/superadmin/api.ts";
import type { OrgDetail } from "../../features/superadmin/types.ts";
import { CfgCard, UsageMeter } from "../config/parts.tsx";
import { errorMessage } from "../states.tsx";
import { Accordion } from "../ui/accordion.tsx";
import { Button } from "../ui/button.tsx";
import { Input, Select } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { toast } from "../ui/toast.tsx";
import {
  draftFromOverrides,
  FLAG_LIMITS,
  NUMERIC_LIMITS,
  type OverrideDraft,
  overridesFromDraft,
  PLAN_OPTIONS,
  planSummary,
} from "./org-form.ts";

/** Plano da organização, uso atual e ajustes de limite feitos pelo superadmin. */
export function PlanLimitsCard({ org }: { org: OrgDetail }) {
  const id = useId();
  const update = useUpdateOrganizationPlan(org.id);
  const [plan, setPlan] = useState<Plan>(org.plan);
  const [draft, setDraft] = useState<OverrideDraft>(() => draftFromOverrides(org.limitOverrides));
  const [error, setError] = useState<string | null>(null);
  const base = PLAN_LIMITS[plan];
  const overrideCount = Object.keys(org.limitOverrides).length;

  useEffect(() => {
    setPlan(org.plan);
    setDraft(draftFromOverrides(org.limitOverrides));
  }, [org.plan, org.limitOverrides]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = overridesFromDraft(draft);
    if (parsed.error !== null) return setError(parsed.error);
    update.mutate(
      { plan, limitOverrides: parsed.value },
      {
        onSuccess: (o) => toast(`${o.name} agora está no plano ${PLAN_LABELS[o.plan]}.`),
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const people = org.members.filter((m) => m.active).length;
  const pipelineCount = org.pipelines.length;

  return (
    <CfgCard
      labelledBy={`${id}-titulo`}
      title="Plano e limites"
      description="Rebaixar não apaga nada: o que passar do limite fica só leitura até caber."
    >
      <form className="form-stack" onSubmit={submit} noValidate>
        <Field label="Plano" htmlFor={`${id}-plano`} hint={planSummary(plan)}>
          <Select
            id={`${id}-plano`}
            value={plan}
            onChange={(e) => {
              setPlan(e.target.value as Plan);
              setError(null);
            }}
          >
            {PLAN_OPTIONS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
        <div className="meters">
          <UsageMeter label="Pessoas ativas" used={people} limit={org.limits.users} />
          <UsageMeter
            label="Números de WhatsApp"
            used={org.connections.length}
            limit={org.limits.whatsappConnections}
          />
          <UsageMeter label="Pipelines ativos" used={pipelineCount} limit={org.limits.pipelines} />
        </div>
        <Accordion
          bare
          level={3}
          className="sa-overrides"
          title="Ajustar limites desta organização"
          meta={overrideCount ? countText(overrideCount) : "segue o plano"}
          defaultOpen={overrideCount > 0}
        >
          <p className="cfg-note muted">Em branco, vale o número do plano escolhido.</p>
          <div className="sa-limits">
            {NUMERIC_LIMITS.map(({ key, label }) => (
              <Field key={key} label={label} htmlFor={`${id}-${key}`}>
                <Input
                  id={`${id}-${key}`}
                  inputMode="numeric"
                  value={draft[key] === "sem-limite" ? "" : draft[key]}
                  placeholder={base[key] === null ? "sem limite" : `${base[key]} (do plano)`}
                  onChange={(e) => {
                    setDraft((d) => ({ ...d, [key]: e.target.value.replace(/\D/g, "") }));
                    setError(null);
                  }}
                />
              </Field>
            ))}
            {FLAG_LIMITS.map(({ key, label }) => (
              <Field key={key} label={label} htmlFor={`${id}-${key}`}>
                <Select
                  id={`${id}-${key}`}
                  value={draft[key]}
                  onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                >
                  <option value="">
                    {base[key] ? "Liberado (do plano)" : "Bloqueado (do plano)"}
                  </option>
                  <option value="true">Liberado</option>
                  <option value="false">Bloqueado</option>
                </Select>
              </Field>
            ))}
          </div>
        </Accordion>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="cfg-actions">
          <Button type="submit" variant="primary" disabled={update.isPending}>
            Salvar plano
          </Button>
        </div>
      </form>
    </CfgCard>
  );
}

function countText(n: number) {
  return n === 1 ? "1 ajuste" : `${n} ajustes`;
}
