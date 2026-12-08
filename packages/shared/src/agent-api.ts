import { z } from "zod";

const text = (max: number) => z.string().trim().max(max).nullish();

/** Tamanho máximo de um texto em `campos` (o resto é cortado, o evento não é recusado). */
const CAMPO_MAX = 2000;

/**
 * Valor de `campos`: só valor simples, que o painel do card sabe mostrar. Objeto e lista viram
 * o texto JSON e texto longo é cortado, em vez de recusar o evento da Ana.
 */
const campoValue = z.preprocess(
  (v) => {
    const value = v !== null && typeof v === "object" ? JSON.stringify(v) : v;
    return typeof value === "string" ? value.slice(0, CAMPO_MAX) : value;
  },
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);

const REQUIRED = new Set(["event_id", "telefone", "status_funil", "atualizado_em"]);
const isBlank = (v: unknown) => typeof v === "string" && v.trim() === "";

/** O n8n manda "" em campo sem valor: nos opcionais (e dentro do handoff) isso vale null. */
function blankOptionalsToNull(input: unknown): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (REQUIRED.has(key)) out[key] = value;
    else if (isBlank(value)) out[key] = null;
    else if (key === "handoff" && value && typeof value === "object" && !Array.isArray(value)) {
      out[key] = Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, isBlank(v) ? null : v]),
      );
    } else out[key] = value;
  }
  return out;
}

/**
 * Evento de lead que um agente externo (a Ana, no n8n) manda ao CRM.
 * Campos opcionais aceitam `null` ou "" (vira null), como o n8n costuma mandar.
 */
export const AgentLeadEventSchema = z.preprocess(
  blankOptionalsToNull,
  z.object({
    event_id: z.string().trim().min(1).max(200),
    telefone: z.string().trim().min(1).max(40),
    status_funil: z.string().trim().min(1).max(60),
    atualizado_em: z.iso.datetime({ offset: true }),
    nome: text(200),
    procedimento: text(200),
    unidade: text(200),
    temperatura: z.enum(["frio", "morno", "quente"]).nullish(),
    origem: text(100),
    campanha: text(200),
    em_handoff: z.boolean().nullish(),
    handoff: z.object({ tipo: text(100), motivo: text(500), destino: text(200) }).nullish(),
    pre_reserva: text(200),
    opt_in_followup: z.boolean().nullish(),
    campos: z.record(z.string().max(60), campoValue).nullish(),
  }),
);

export type AgentLeadEvent = z.infer<typeof AgentLeadEventSchema>;
