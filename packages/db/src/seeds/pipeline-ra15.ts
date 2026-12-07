import { createPipeline, type StageSeed } from "../pipelines.ts";
import type { Tx } from "../with-org.ts";

/** Etapas RA-15 da Ana: Novo → … → Pós-atendimento; laterais Não compareceu e Inativo. */
export const RA15_STAGES: StageSeed[] = [
  { key: "novo", name: "Novo", color: "#9FB1B1", order: 0, kind: "open", isInitial: true },
  {
    key: "informado",
    name: "Informado",
    color: "#7AA7C7",
    order: 1,
    kind: "open",
    isInitial: false,
  },
  {
    key: "qualificado",
    name: "Qualificado",
    color: "#C9A227",
    order: 2,
    kind: "open",
    isInitial: false,
  },
  {
    key: "pre_reservado",
    name: "Pré-reservado",
    color: "#B4660F",
    order: 3,
    kind: "open",
    isInitial: false,
  },
  {
    key: "confirmado",
    name: "Confirmado",
    color: "#0E6E63",
    order: 4,
    kind: "open",
    isInitial: false,
  },
  {
    key: "pos_atendimento",
    name: "Pós-atendimento",
    color: "#1B2A2E",
    order: 5,
    kind: "won",
    isInitial: false,
  },
  {
    key: "no_show",
    name: "Não compareceu",
    color: "#B3261E",
    order: 6,
    kind: "lost",
    isInitial: false,
  },
  { key: "inativo", name: "Inativo", color: "#B9C6C4", order: 7, kind: "lost", isInitial: false },
];

/** "Atendimento Ana": funil padrão da organização, com card automático. */
export function seedPipelineRa15(tx: Tx, organizationId: string) {
  return createPipeline(
    tx,
    organizationId,
    { name: "Atendimento Ana", isDefault: true, autoCreateDeals: true },
    RA15_STAGES,
  );
}
