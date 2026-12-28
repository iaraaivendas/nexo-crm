import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth.ts";
import { orgColumns } from "./common.ts";

export type ImportKind = "contatos" | "historico";
export type ImportFormat = "csv" | "whatsapp";
export type ImportBatchStatus = "ativa" | "desfeita";

/**
 * O que a importação gravou, para poder desfazer. Guarda só ids e marcas (hash com o id do
 * lote): nenhum nome, telefone, e-mail, tag ou mensagem do arquivo.
 * - `mark` é o hash do contato como a importação o deixou: se mudou, alguém mexeu nele;
 * - `fields` é o hash de cada campo que a importação preencheu num contato que já existia;
 * - `tags` são os hashes das tags que ela acrescentou;
 * - `setLastAt` é a última mensagem que ela pôs na conversa, para refazer a prévia.
 */
export interface ImportUndoData {
  contacts: { id: string; mark: string }[];
  patched: { id: string; fields: Record<string, string>; tags: string[] }[];
  conversations: { id: string; created: boolean; setLastAt: string | null }[];
}

/** Resultado de desfazer: o que sai e o que fica porque alguém já usou. */
export interface ImportUndoSummary {
  remove: { mensagens: number; conversas: number; contatos: number; revertidos: number };
  keep: { conversas: number; contatos: number; revertidos: number };
}

/** Uma importação feita pela tela de Importação (entrega de 28/12/2026). */
export const importBatches = pgTable(
  "import_batches",
  {
    ...orgColumns(),
    kind: text("kind").$type<ImportKind>().notNull(),
    format: text("format").$type<ImportFormat>().notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    /** Os mesmos totais que a tela mostrou ao terminar (só números). */
    totals: jsonb("totals").$type<Record<string, number>>().notNull(),
    undo: jsonb("undo").$type<ImportUndoData>().notNull(),
    status: text("status").$type<ImportBatchStatus>().notNull().default("ativa"),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    undoneBy: text("undone_by").references(() => user.id, { onDelete: "set null" }),
    undoResult: jsonb("undo_result").$type<ImportUndoSummary>(),
  },
  (t) => [index("import_batches_organization_id_idx").on(t.organizationId, t.createdAt.desc())],
);

export type ImportBatch = typeof importBatches.$inferSelect;
