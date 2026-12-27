import { Bot, type LucideIcon, MessagesSquare, Smartphone, Upload } from "lucide-react";

export type WhatsappPath =
  | "/caixa"
  | "/whatsapp/agentes"
  | "/whatsapp/conexoes"
  | "/whatsapp/importar";

export interface WhatsappModule {
  to: WhatsappPath;
  label: string;
  icon: LucideIcon;
  adminOnly: boolean;
}

/**
 * Módulos do submenu WhatsApp, na ordem em que aparecem. Um módulo novo (ex.: modelos de
 * mensagem) entra aqui e ganha a rota dele em `routes/_app/whatsapp/`. As Conversas ficam em
 * `/caixa` para não quebrar links salvos nem os avisos que já apontam para lá.
 */
export const WHATSAPP_MODULES: readonly WhatsappModule[] = [
  { to: "/caixa", label: "Conversas", icon: MessagesSquare, adminOnly: false },
  { to: "/whatsapp/agentes", label: "Agentes de IA", icon: Bot, adminOnly: true },
  { to: "/whatsapp/conexoes", label: "Conexões", icon: Smartphone, adminOnly: true },
  { to: "/whatsapp/importar", label: "Importação", icon: Upload, adminOnly: true },
];

const within = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`);

/** Módulo da página atual, ou `undefined` fora do WhatsApp. */
export const currentWhatsappModule = (pathname: string) =>
  WHATSAPP_MODULES.find((m) => within(pathname, m.to));

export const inWhatsapp = (pathname: string) =>
  within(pathname, "/caixa") || within(pathname, "/whatsapp");

export const whatsappModulesFor = (isAdmin: boolean) =>
  WHATSAPP_MODULES.filter((m) => isAdmin || !m.adminOnly);
