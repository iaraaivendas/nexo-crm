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

/** O que desfazer a importação tira e o que fica porque alguém já usou. */
export interface UndoSummary {
  remove: { mensagens: number; conversas: number; contatos: number; revertidos: number };
  keep: { conversas: number; contatos: number; revertidos: number };
}

/** Uma importação feita pela tela, para a lista "Últimas importações". */
export interface ImportBatchItem {
  id: string;
  kind: "contatos" | "historico";
  format: "csv" | "whatsapp";
  createdAt: string;
  createdByName: string | null;
  totals: Partial<Record<ContactAction, number>> & Partial<HistoryTotals>;
  status: "ativa" | "desfeita";
  undoneAt: string | null;
  undoneByName: string | null;
  undoUntil: string;
  canUndo: boolean;
  result: UndoSummary | null;
}
