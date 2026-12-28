import type { Tx } from "@nexo/db";
import * as schema from "@nexo/db";
import { type CsvTable, normalizePhone, splitTags } from "@nexo/shared";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { Invalid } from "../lib/errors.ts";
import type { ImportRecorder } from "./undo.ts";

/** Colunas que a tela mapeia: o valor é o nome da coluna no arquivo. */
export const contactMappingSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  phone: z.string().trim().min(1).max(200),
  email: z.string().trim().min(1).max(200).optional(),
  tags: z.string().trim().min(1).max(200).optional(),
  origin: z.string().trim().min(1).max(200).optional(),
  notes: z.string().trim().min(1).max(200).optional(),
});
export type ContactMapping = z.infer<typeof contactMappingSchema>;

export type ContactAction = "criar" | "atualizar" | "igual" | "recusar";

export interface ContactPreviewRow {
  line: number;
  action: ContactAction;
  reason?: string;
  name?: string;
  phone?: string;
  /** Campos que a importação preenche num contato que já existe. */
  changes?: string[];
}

export type ContactTotals = Record<ContactAction, number>;

type Contact = typeof schema.contacts.$inferSelect;
type Patch = Partial<Pick<Contact, "email" | "tags" | "origin" | "notes">>;

interface PlannedRow extends ContactPreviewRow {
  create?: typeof schema.contacts.$inferInsert;
  update?: { id: string; patch: Patch; addedTags: string[] };
}

export const MAX_IMPORT_ROWS = 20_000;
/** A prévia mostra todas as recusadas e só as primeiras das outras. */
const PREVIEW_ROWS_PER_ACTION = 200;
const isEmail = (s: string) => z.email().safeParse(s).success;

function columnIndex(table: CsvTable, mapping: ContactMapping) {
  const index: Partial<Record<keyof ContactMapping, number>> = {};
  for (const [key, header] of Object.entries(mapping) as [keyof ContactMapping, string][]) {
    const i = table.headers.indexOf(header);
    if (i < 0) throw Invalid(["mapping", key], "Coluna não encontrada no arquivo");
    index[key] = i;
  }
  return index;
}

/**
 * Decide o que cada linha faz. Chave: organização + telefone normalizado (com e sem o nono
 * dígito são o mesmo contato). Contato que existe só ganha o que está vazio, e as tags se
 * juntam; nome, e-mail, origem e observações já preenchidos nunca mudam. `optIn` nunca é
 * presumido.
 */
export async function planContactImport(
  tx: Tx,
  orgId: string,
  table: CsvTable,
  mapping: ContactMapping,
): Promise<PlannedRow[]> {
  if (table.rows.length > MAX_IMPORT_ROWS) {
    throw Invalid(["content"], `O arquivo passa de ${MAX_IMPORT_ROWS} linhas`);
  }
  const col = columnIndex(table, mapping);
  const cell = (cells: string[], key: keyof ContactMapping) => {
    const i = col[key];
    return i === undefined ? "" : (cells[i] ?? "").trim();
  };

  const parsed = table.rows.map(({ line, cells }) => {
    const rawPhone = cell(cells, "phone");
    return {
      line,
      rawPhone,
      phone: rawPhone ? normalizePhone(rawPhone) : null,
      name: cell(cells, "name"),
      email: cell(cells, "email"),
      tags: splitTags(cell(cells, "tags")),
      origin: cell(cells, "origin"),
      notes: cell(cells, "notes"),
    };
  });

  const phones = [...new Set(parsed.flatMap((p) => (p.phone ? [p.phone] : [])))];
  const existing = new Map<string, Contact>();
  for (let i = 0; i < phones.length; i += 1000) {
    const chunk = phones.slice(i, i + 1000);
    const rows = await tx
      .select()
      .from(schema.contacts)
      .where(inArray(schema.contacts.phone, chunk));
    for (const r of rows) if (r.phone) existing.set(r.phone, r);
  }

  const seen = new Map<string, number>();
  return parsed.map((p): PlannedRow => {
    const refuse = (reason: string): PlannedRow => ({ line: p.line, action: "recusar", reason });
    if (!p.rawPhone) return refuse("Sem telefone");
    if (!p.phone) return refuse("Telefone inválido");
    const first = seen.get(p.phone);
    if (first !== undefined) return refuse(`Telefone repetido (linha ${first})`);
    seen.set(p.phone, p.line);
    if (p.email && (p.email.length > 200 || !isEmail(p.email))) return refuse("E-mail inválido");
    if (p.name.length > 200) return refuse("Nome com mais de 200 letras");
    if (p.origin.length > 100) return refuse("Origem com mais de 100 letras");
    if (p.notes.length > 5000) return refuse("Observações com mais de 5.000 letras");
    if (p.tags.some((t) => t.length > 50)) return refuse("Tag com mais de 50 letras");

    const current = existing.get(p.phone);
    if (!current) {
      return {
        line: p.line,
        action: "criar",
        name: p.name || p.phone,
        phone: p.phone,
        create: {
          organizationId: orgId,
          name: p.name || p.phone,
          phone: p.phone,
          email: p.email || null,
          tags: p.tags.slice(0, 50),
          origin: p.origin || "importacao",
          notes: p.notes || null,
        },
      };
    }

    const patch: Patch = {};
    const changes: string[] = [];
    if (p.email && !current.email) {
      patch.email = p.email;
      changes.push("e-mail");
    }
    const added = p.tags.filter((t) => !current.tags.includes(t));
    let addedTags: string[] = [];
    if (added.length) {
      patch.tags = [...current.tags, ...added].slice(0, 50);
      addedTags = patch.tags.filter((t) => !current.tags.includes(t));
      changes.push("tags");
    }
    if (p.origin && !current.origin) {
      patch.origin = p.origin;
      changes.push("origem");
    }
    if (p.notes && !current.notes) {
      patch.notes = p.notes;
      changes.push("observações");
    }
    const base = { line: p.line, name: current.name, phone: p.phone };
    if (!changes.length) return { ...base, action: "igual" };
    return { ...base, action: "atualizar", changes, update: { id: current.id, patch, addedTags } };
  });
}

export function contactTotals(rows: ContactPreviewRow[]): ContactTotals {
  const totals: ContactTotals = { criar: 0, atualizar: 0, igual: 0, recusar: 0 };
  for (const r of rows) totals[r.action]++;
  return totals;
}

/** Linhas para a tela: sem os dados internos, todas as recusadas e as primeiras das outras. */
export function previewRows(rows: PlannedRow[]): ContactPreviewRow[] {
  const shown: Record<ContactAction, number> = { criar: 0, atualizar: 0, igual: 0, recusar: 0 };
  const out: ContactPreviewRow[] = [];
  for (const { create: _c, update: _u, ...row } of rows) {
    if (row.action !== "recusar" && shown[row.action] >= PREVIEW_ROWS_PER_ACTION) continue;
    shown[row.action]++;
    out.push(row);
  }
  return out;
}

/**
 * Grava o plano na mesma transação em que foi calculado e anota no lote o que criou e o que
 * preencheu. Devolve se algo mudou.
 */
export async function applyContactImport(
  tx: Tx,
  rows: PlannedRow[],
  recorder: ImportRecorder,
): Promise<boolean> {
  const creates = rows.flatMap((r) => (r.create ? [r.create] : []));
  let changed = false;
  for (let i = 0; i < creates.length; i += 500) {
    const created = await tx
      .insert(schema.contacts)
      .values(creates.slice(i, i + 500))
      .onConflictDoNothing()
      .returning();
    for (const c of created) recorder.createdContact(c);
    changed ||= created.length > 0;
  }
  for (const r of rows) {
    if (!r.update) continue;
    const { patch, addedTags } = r.update;
    await tx.update(schema.contacts).set(patch).where(eq(schema.contacts.id, r.update.id));
    recorder.patchedContact(
      r.update.id,
      {
        email: patch.email ?? undefined,
        origin: patch.origin ?? undefined,
        notes: patch.notes ?? undefined,
      },
      addedTags,
    );
    changed = true;
  }
  return changed;
}
