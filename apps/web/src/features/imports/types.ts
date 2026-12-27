export type ContactField = "name" | "phone" | "email" | "tags" | "origin" | "notes";
/** Coluna do arquivo escolhida para cada campo; o telefone é obrigatório. */
export type ContactMapping = Partial<Record<ContactField, string>> & { phone: string };
export type ContactAction = "criar" | "atualizar" | "igual" | "recusar";

export interface ContactPreviewRow {
  line: number;
  action: ContactAction;
  reason?: string;
  name?: string;
  phone?: string;
  changes?: string[];
}

export interface ContactPreview {
  totals: Record<ContactAction, number>;
  rows: ContactPreviewRow[];
}

export type HistoryRequest =
  | {
      format: "whatsapp";
      content: string;
      contactId: string;
      connectionId: string;
      clinicAuthor: string;
    }
  | { format: "csv"; content: string; connectionId: string; contactAuthors: string[] };

export interface HistoryTotals {
  novas: number;
  repetidas: number;
  sistema: number;
  recusadas: number;
}

export interface HistoryPreview {
  totals: HistoryTotals;
  conversations: { novas: number; existentes: number };
  contactsToCreate: number;
  refused: { line: number; reason: string }[];
}
