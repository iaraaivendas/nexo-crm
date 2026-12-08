export type RealtimeEvent =
  /** direction "in" = o contato escreveu (a tela toca o som); "out" = saiu pelo CRM ou pelo celular. */
  | { type: "message.created"; conversationId: string; messageId: string; direction: "in" | "out" }
  | { type: "message.updated"; conversationId: string; messageId: string; status: string }
  | { type: "conversation.updated"; conversationId: string }
  | { type: "deal.moved"; dealId: string; pipelineId: string; stageId: string }
  | { type: "connection.updated"; connectionId: string; state: string }
  | { type: "appointment.updated"; appointmentId: string }
  | { type: "contact.updated"; contactId: string }
  /** A Ana passou o atendimento para a equipe (handoff novo): a tela toca o som. */
  | { type: "handoff.started"; contactId: string; conversationId: string | null };

export type RealtimeEventType = RealtimeEvent["type"];

/** Canal Redis por organização: a API e o worker publicam; o WebSocket repassa ao navegador. */
export const realtimeChannel = (organizationId: string) => `nexo:org:${organizationId}`;
