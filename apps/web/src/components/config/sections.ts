/** Seções de Configurações, na ordem da sub-navegação (PLANO Task 8 + agentes). */
export const CONFIG_SECTIONS = [
  { to: "/configuracoes/time", label: "Time", adminOnly: true },
  { to: "/configuracoes/funis", label: "Funis", adminOnly: true },
  { to: "/configuracoes/conexoes", label: "Conexões", adminOnly: true },
  { to: "/configuracoes/agenda", label: "Agenda e unidades", adminOnly: true },
  { to: "/configuracoes/minha-conta", label: "Minha conta e Google", adminOnly: false },
  { to: "/configuracoes/organizacao", label: "Organização", adminOnly: true },
  { to: "/configuracoes/agentes", label: "Agentes", adminOnly: true },
] as const;

export type ConfigPath = (typeof CONFIG_SECTIONS)[number]["to"];
