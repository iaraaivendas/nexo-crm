import { z } from "zod";

const text = (max: number) => z.string().trim().max(max).nullish();

/**
 * Evento de lead que um agente externo (a Ana, no n8n) manda ao CRM.
 * Campos opcionais aceitam `null`, como o n8n costuma mandar.
 */
export const AgentLeadEventSchema = z.object({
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
  campos: z.record(z.string().max(60), z.unknown()).nullish(),
});

export type AgentLeadEvent = z.infer<typeof AgentLeadEventSchema>;
