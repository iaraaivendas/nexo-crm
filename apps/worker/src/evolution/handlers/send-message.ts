import { handleMessagesUpsert } from "./messages-upsert.ts";

/**
 * SEND_MESSAGE: mensagem enviada pela API da Evolution (Ana/n8n ou o próprio CRM).
 * Mesmo fluxo do MESSAGES_UPSERT; o normalizador marca `source: "api"`.
 */
export const handleSendMessage = handleMessagesUpsert;
