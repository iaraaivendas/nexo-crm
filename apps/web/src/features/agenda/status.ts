import type { AppointmentStatus } from "./types.ts";

/** Rótulo do estado de um agendamento (singular, para chips). */
export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  pre_reservado: "Pré-reserva",
  confirmado: "Confirmado",
  realizado: "Realizado",
  nao_compareceu: "Não compareceu",
  cancelado: "Cancelado",
};

/** Rótulo no plural, para contagens ("71 confirmados"). */
export const STATUS_LABEL_PLURAL: Record<AppointmentStatus, string> = {
  pre_reservado: "Pré-reservados",
  confirmado: "Confirmados",
  realizado: "Realizados",
  nao_compareceu: "Não compareceu",
  cancelado: "Cancelados",
};

/** Classe do chip de cada estado. */
export const STATUS_CHIP: Record<AppointmentStatus, string> = {
  pre_reservado: "chip chip-hand",
  confirmado: "chip chip-ok",
  realizado: "chip chip-ana",
  nao_compareceu: "chip chip-danger",
  cancelado: "chip chip-mute",
};

/** Ordem de exibição nos gráficos e filtros. */
export const STATUS_ORDER: AppointmentStatus[] = [
  "confirmado",
  "realizado",
  "pre_reservado",
  "nao_compareceu",
  "cancelado",
];

/** Cor de cada estado em gráficos (mesmas da grade da Agenda). */
export const STATUS_COLOR: Record<AppointmentStatus, string> = {
  confirmado: "#0e6e63",
  pre_reservado: "#c98a3c",
  realizado: "#8e9a9d",
  nao_compareceu: "#c9534a",
  cancelado: "#c4beb3",
};
