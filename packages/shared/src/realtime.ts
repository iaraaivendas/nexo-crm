export type RealtimeEvent =
  | { type: "message.created"; conversationId: string; messageId: string }
  | { type: "message.updated"; conversationId: string; messageId: string; status: string }
  | { type: "conversation.updated"; conversationId: string }
  | { type: "deal.moved"; dealId: string; pipelineId: string; stageId: string }
  | { type: "connection.updated"; connectionId: string; state: string }
  | { type: "appointment.updated"; appointmentId: string }
  | { type: "contact.updated"; contactId: string };

export type RealtimeEventType = RealtimeEvent["type"];

/** Canal Redis por organização: a API e o worker publicam; o WebSocket repassa ao navegador. */
export const realtimeChannel = (organizationId: string) => `nexo:org:${organizationId}`;
