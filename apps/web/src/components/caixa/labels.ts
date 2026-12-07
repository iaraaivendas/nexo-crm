import type {
  MessageAuthor,
  MessageStatus,
  MessageType,
} from "../../features/conversations/types.ts";

/** Quem enviou, como a caixa mostra: "Ana", "Celular da clínica", "Você" ou o nome do usuário. */
export function authorLabel(author: MessageAuthor, meId?: string | null): string {
  switch (author.type) {
    case "contact":
      return "Contato";
    case "agent":
      return author.name || "Ana";
    case "team_phone":
      return "Celular da clínica";
    case "user":
      return author.id === meId ? "Você" : author.name;
  }
}

export const TYPE_LABEL: Record<MessageType, string> = {
  text: "Mensagem",
  image: "Imagem",
  audio: "Áudio",
  video: "Vídeo",
  document: "Documento",
  sticker: "Figurinha",
  location: "Localização",
  contact: "Contato",
  other: "Mensagem",
};

/** Trecho da última mensagem na lista: "Ana: Posso te explicar…" */
export function previewText(
  last: { text: string; type: MessageType; author: MessageAuthor } | null,
  meId?: string | null,
): string {
  if (!last) return "Sem mensagens";
  const body = last.text?.trim() || TYPE_LABEL[last.type];
  if (last.author.type === "contact") return body;
  return `${authorLabel(last.author, meId)}: ${body}`;
}

export const STATUS_TEXT: Record<MessageStatus, string> = {
  enviando: "Enviando",
  enviada: "Enviada",
  entregue: "Entregue",
  lida: "Lida",
  falhou: "Falhou",
};
