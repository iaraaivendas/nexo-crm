import { type LimitKey, PLAN_LABELS, PLAN_LIMITS, type Plan, type PlanLimits } from "@nexo/shared";

/** Endereço (slug) da organização a partir do nome: "Clínica Aurora" → "clinica-aurora". */
export function orgSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
}

/** Resumo de um plano para o seletor: "2 pessoas · 1 número · 2 pipelines · sem API de agentes". */
export function planSummary(plan: Plan): string {
  const l = PLAN_LIMITS[plan];
  return [
    `${l.users} pessoas`,
    `${l.whatsappConnections} ${l.whatsappConnections === 1 ? "número" : "números"}`,
    l.pipelines === null ? "pipelines ilimitados" : `${l.pipelines} pipelines`,
    l.agentApi ? "API de agentes" : "sem API de agentes",
    ...(l.iaModule ? ["módulo de IA"] : []),
  ].join(" · ");
}

export const PLAN_OPTIONS = (Object.keys(PLAN_LIMITS) as Plan[]).map((p) => ({
  id: p,
  label: PLAN_LABELS[p],
  summary: planSummary(p),
}));

export const NUMERIC_LIMITS: { key: Exclude<LimitKey, "agentApi" | "iaModule">; label: string }[] =
  [
    { key: "users", label: "Pessoas" },
    { key: "whatsappConnections", label: "Números de WhatsApp" },
    { key: "pipelines", label: "Pipelines" },
    { key: "stagesPerPipeline", label: "Etapas por pipeline" },
  ];
export const FLAG_LIMITS: { key: "agentApi" | "iaModule"; label: string }[] = [
  { key: "agentApi", label: "API de agentes" },
  { key: "iaModule", label: "Módulo de IA" },
];

/** Campos do formulário de ajustes: "" = segue o plano. */
export type OverrideDraft = Record<LimitKey, string>;

export function draftFromOverrides(o: Partial<PlanLimits>): OverrideDraft {
  const v = (x: unknown) => (x === undefined ? "" : x === null ? "sem-limite" : String(x));
  return {
    users: v(o.users),
    whatsappConnections: v(o.whatsappConnections),
    pipelines: v(o.pipelines),
    stagesPerPipeline: v(o.stagesPerPipeline),
    agentApi: v(o.agentApi),
    iaModule: v(o.iaModule),
  };
}

/** Converte o formulário em `limitOverrides`; devolve o primeiro erro, se houver. */
export function overridesFromDraft(
  d: OverrideDraft,
): { value: Partial<PlanLimits>; error: null } | { value: null; error: string } {
  const out: Partial<PlanLimits> = {};
  for (const { key, label } of NUMERIC_LIMITS) {
    const raw = d[key].trim();
    if (!raw) continue;
    if (key === "pipelines" && raw === "sem-limite") {
      out.pipelines = null;
      continue;
    }
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1)
      return { value: null, error: `${label}: use um número inteiro a partir de 1.` };
    out[key] = n;
  }
  for (const { key } of FLAG_LIMITS) {
    if (d[key] === "true") out[key] = true;
    else if (d[key] === "false") out[key] = false;
  }
  return { value: out, error: null };
}
