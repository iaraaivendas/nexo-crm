import type { Mail } from "./mail.ts";

export function invitationMail(to: string, organizationName: string, link: string): Mail {
  return {
    to,
    subject: `Convite para ${organizationName} no Nexo CRM`,
    text: `Você foi convidado para entrar em ${organizationName} no Nexo CRM.\n\nAceite o convite: ${link}\n\nO convite vale por 7 dias.`,
  };
}
