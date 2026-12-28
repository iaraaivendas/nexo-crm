import { createHmac, randomUUID } from "node:crypto";
import * as schema from "@nexo/db";
import {
  type ImportBatch,
  type ImportFormat,
  type ImportKind,
  type ImportUndoData,
  type ImportUndoSummary,
  messagePreview,
  type Tx,
} from "@nexo/db";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Conflict, NotFound } from "../lib/errors.ts";

/** Por quanto tempo a importação pode ser desfeita. */
export const UNDO_WINDOW_MS = 7 * 24 * 3600_000;
const CHUNK = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Contact = typeof schema.contacts.$inferSelect;
/** Campos que a importação de contatos preenche quando estão vazios. */
type FilledField = "email" | "origin" | "notes";

/** JSON com as chaves em ordem: o mesmo objeto sempre dá o mesmo texto. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a < b ? -1 : 1,
    );
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * Chave das marcas do desfazer, tirada da chave de cifra do servidor (que nunca é trocada).
 * Sem ela, quem lê o banco não consegue testar palpites de telefone, e-mail ou tag.
 */
export const undoKey = (encryptionKey: string) =>
  createHmac("sha256", Buffer.from(encryptionKey, "base64")).update("nexo:import-undo:v1").digest();

/** Marca de um valor (HMAC com o id do lote): compara sem guardar o valor. */
const undoHash = (key: Buffer, batchId: string, ...parts: string[]) =>
  createHmac("sha256", key)
    .update([batchId, ...parts].join("\u0000"))
    .digest("hex");

const EMPTY_UNDO: ImportUndoData = { contacts: [], patched: [], conversations: [] };

function contactMark(key: Buffer, batchId: string, c: Contact) {
  return undoHash(
    key,
    batchId,
    "contato",
    stable([
      c.name,
      c.phone,
      c.waJid,
      c.email,
      c.avatarUrl,
      c.origin,
      [...c.tags].sort(),
      c.fields,
      c.optIn,
      c.notes,
    ]),
  );
}

const chunks = <T>(items: T[]) => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK));
  return out;
};

/** Anota, durante a importação, o que ela gravou. O lote só é salvo se algo mudou. */
export class ImportRecorder {
  readonly id = randomUUID();
  private readonly data: ImportUndoData = { contacts: [], patched: [], conversations: [] };

  constructor(private readonly key: Buffer) {}

  createdContact(c: Contact) {
    this.data.contacts.push({ id: c.id, mark: contactMark(this.key, this.id, c) });
  }

  patchedContact(id: string, filled: Partial<Record<FilledField, string>>, addedTags: string[]) {
    const fields: Record<string, string> = {};
    for (const [field, value] of Object.entries(filled)) {
      if (value) fields[field] = undoHash(this.key, this.id, "campo", field, value);
    }
    const tags = addedTags.map((t) => undoHash(this.key, this.id, "tag", t));
    this.data.patched.push({ id, fields, tags });
  }

  conversation(id: string, created: boolean, setLastAt: Date | null) {
    this.data.conversations.push({ id, created, setLastAt: setLastAt?.toISOString() ?? null });
  }

  /** Grava o lote na mesma transação da importação; devolve o id, ou null se nada mudou. */
  async save(
    tx: Tx,
    orgId: string,
    meta: { kind: ImportKind; format: ImportFormat; createdBy: string | null; totals: object },
    changed: boolean,
  ): Promise<string | null> {
    if (!changed) return null;
    await tx.insert(schema.importBatches).values({
      id: this.id,
      organizationId: orgId,
      kind: meta.kind,
      format: meta.format,
      createdBy: meta.createdBy,
      totals: meta.totals as Record<string, number>,
      undo: this.data,
    });
    return this.id;
  }
}

/** Mensagens da importação: `raw.lote` aponta para o lote. */
export const importedRaw = (format: ImportFormat, batchId: string) => ({
  importado: format,
  lote: batchId,
});

interface UndoPlan {
  summary: ImportUndoSummary;
  conversationIds: string[];
  deleteConversations: string[];
  refresh: { id: string; setLastAt: string }[];
  deleteContacts: string[];
  reverts: { id: string; set: Partial<Pick<Contact, FilledField | "tags">> }[];
}

const loteIs = (batchId: string) => sql`${schema.messages.raw}->>'lote' = ${batchId}`;

/** Decide o que sai e o que fica, sem mudar nada. */
async function planUndo(tx: Tx, batch: ImportBatch, key: Buffer): Promise<UndoPlan> {
  const m = schema.messages;
  const cv = schema.conversations;
  const undo = batch.undo;
  const conversationIds = undo.conversations.map((c) => c.id);

  const counts = new Map<string, { mine: number; others: number }>();
  const current = new Map<string, { assignedTo: string | null }>();
  const noticed = new Set<string>();
  const linked = new Set<string>();
  for (const ids of chunks(conversationIds)) {
    const rows = await tx
      .select({
        id: m.conversationId,
        mine: sql<number>`count(*) filter (where ${loteIs(batch.id)})`.mapWith(Number),
        others:
          sql<number>`count(*) filter (where not coalesce(${loteIs(batch.id)}, false))`.mapWith(
            Number,
          ),
      })
      .from(m)
      .where(inArray(m.conversationId, ids))
      .groupBy(m.conversationId);
    for (const r of rows) counts.set(r.id, { mine: r.mine, others: r.others });
    const convs = await tx
      .select({ id: cv.id, assignedTo: cv.assignedTo })
      .from(cv)
      .where(inArray(cv.id, ids));
    for (const c of convs) current.set(c.id, c);
    const notices = await tx
      .select({ id: schema.agentNotices.conversationId })
      .from(schema.agentNotices)
      .where(inArray(schema.agentNotices.conversationId, ids));
    for (const n of notices) noticed.add(n.id);
    const deals = await tx
      .select({ id: schema.deals.conversationId })
      .from(schema.deals)
      .where(inArray(schema.deals.conversationId, ids));
    for (const d of deals) if (d.id) linked.add(d.id);
  }

  const summary: ImportUndoSummary = {
    remove: { mensagens: 0, conversas: 0, contatos: 0, revertidos: 0 },
    keep: { conversas: 0, contatos: 0, revertidos: 0 },
  };
  for (const c of counts.values()) summary.remove.mensagens += c.mine;

  const deleteConversations: string[] = [];
  const refresh: UndoPlan["refresh"] = [];
  for (const c of undo.conversations) {
    const conv = current.get(c.id);
    if (!conv) continue;
    const others = counts.get(c.id)?.others ?? 0;
    const used = others > 0 || conv.assignedTo || noticed.has(c.id) || linked.has(c.id);
    if (c.created && !used) {
      deleteConversations.push(c.id);
      continue;
    }
    if (c.created) summary.keep.conversas++;
    if (c.setLastAt) refresh.push({ id: c.id, setLastAt: c.setLastAt });
  }
  summary.remove.conversas = deleteConversations.length;

  const deleteContacts: string[] = [];
  const goingAway = new Set(deleteConversations);
  const createdIds = undo.contacts.map((c) => c.id);
  const marks = new Map(undo.contacts.map((c) => [c.id, c.mark]));
  for (const ids of chunks(createdIds)) {
    const rows = await tx.select().from(schema.contacts).where(inArray(schema.contacts.id, ids));
    const used = new Set<string>();
    const convs = await tx
      .select({ id: cv.id, contactId: cv.contactId })
      .from(cv)
      .where(inArray(cv.contactId, ids));
    for (const r of convs) if (!goingAway.has(r.id)) used.add(r.contactId);
    const refs = [
      ...(await tx
        .select({ id: schema.deals.contactId })
        .from(schema.deals)
        .where(inArray(schema.deals.contactId, ids))),
      ...(await tx
        .select({ id: schema.appointments.contactId })
        .from(schema.appointments)
        .where(inArray(schema.appointments.contactId, ids))),
      ...(await tx
        .select({ id: schema.timelineEvents.contactId })
        .from(schema.timelineEvents)
        .where(inArray(schema.timelineEvents.contactId, ids))),
    ];
    for (const r of refs) used.add(r.id);
    for (const row of rows) {
      if (!used.has(row.id) && contactMark(key, batch.id, row) === marks.get(row.id)) {
        deleteContacts.push(row.id);
      } else {
        summary.keep.contatos++;
      }
    }
  }
  summary.remove.contatos = deleteContacts.length;

  const reverts: UndoPlan["reverts"] = [];
  const patched = new Map(undo.patched.map((p) => [p.id, p]));
  for (const ids of chunks([...patched.keys()])) {
    const rows = await tx.select().from(schema.contacts).where(inArray(schema.contacts.id, ids));
    for (const row of rows) {
      const p = patched.get(row.id);
      if (!p) continue;
      const set: UndoPlan["reverts"][number]["set"] = {};
      let kept = false;
      for (const [field, hash] of Object.entries(p.fields) as [FilledField, string][]) {
        const value = row[field];
        if (value === null) continue;
        if (undoHash(key, batch.id, "campo", field, value) === hash) set[field] = null;
        else kept = true;
      }
      const added = new Set(p.tags);
      const tags = row.tags.filter((t) => !added.has(undoHash(key, batch.id, "tag", t)));
      if (tags.length !== row.tags.length) set.tags = tags;
      if (Object.keys(set).length) reverts.push({ id: row.id, set });
      // Cada contato conta uma vez: se algum campo fica, ele é "mantido" (o resto volta).
      if (kept) summary.keep.revertidos++;
      else if (Object.keys(set).length) summary.remove.revertidos++;
    }
  }

  return { summary, conversationIds, deleteConversations, refresh, deleteContacts, reverts };
}

async function lockBatch(tx: Tx, id: string, forUpdate: boolean): Promise<ImportBatch> {
  if (!UUID.test(id)) throw NotFound();
  const query = tx.select().from(schema.importBatches).where(eq(schema.importBatches.id, id));
  const [batch] = forUpdate ? await query.for("update") : await query;
  if (!batch) throw NotFound();
  if (batch.status === "desfeita") throw Conflict("import_undone");
  if (Date.now() > batch.createdAt.getTime() + UNDO_WINDOW_MS) throw Conflict("import_expired");
  return batch;
}

/** O que desfazer faria, sem mudar nada. */
export async function previewUndo(tx: Tx, id: string, key: Buffer): Promise<ImportUndoSummary> {
  return (await planUndo(tx, await lockBatch(tx, id, false), key)).summary;
}

/**
 * Segura até o fim da transação os contatos e as conversas do lote, antes de decidir o que
 * sai: mensagem, card, edição ou agendamento que chegarem agora esperam o desfazer terminar,
 * e o que já estava sendo gravado entra na conta. Ordem fixa (contatos, depois conversas, por
 * id), a mesma em todo desfazer.
 */
async function lockRows(tx: Tx, undo: ImportUndoData) {
  const ct = schema.contacts;
  const cv = schema.conversations;
  const contactIds = [...new Set([...undo.contacts, ...undo.patched].map((c) => c.id))].sort();
  for (const ids of chunks(contactIds)) {
    await tx
      .select({ id: ct.id })
      .from(ct)
      .where(inArray(ct.id, ids))
      .orderBy(asc(ct.id))
      .for("update");
  }
  const conversationIds = [...new Set(undo.conversations.map((c) => c.id))].sort();
  for (const ids of chunks(conversationIds)) {
    await tx
      .select({ id: cv.id })
      .from(cv)
      .where(inArray(cv.id, ids))
      .orderBy(asc(cv.id))
      .for("update");
  }
}

/**
 * Desfaz a importação: apaga as mensagens do lote, as conversas que ele criou e ninguém usou,
 * os contatos que ele criou e ninguém mexeu, e esvazia os campos que ele preencheu e ninguém
 * mudou. O que alguém já usou fica, e o resumo diz quanto ficou.
 */
export async function undoImport(
  tx: Tx,
  id: string,
  userId: string | null,
  key: Buffer,
): Promise<ImportUndoSummary> {
  const batch = await lockBatch(tx, id, true);
  await lockRows(tx, batch.undo);
  const plan = await planUndo(tx, batch, key);
  const m = schema.messages;
  const cv = schema.conversations;

  for (const ids of chunks(plan.conversationIds)) {
    await tx.delete(m).where(and(inArray(m.conversationId, ids), loteIs(batch.id)));
  }
  for (const ids of chunks(plan.deleteConversations)) {
    await tx.delete(cv).where(inArray(cv.id, ids));
  }
  for (const r of plan.refresh) {
    const [conv] = await tx
      .select({ lastMessageAt: cv.lastMessageAt })
      .from(cv)
      .where(eq(cv.id, r.id));
    // A conversa ainda mostra a última mensagem da importação: volta para a anterior.
    if (conv?.lastMessageAt?.getTime() !== new Date(r.setLastAt).getTime()) continue;
    const [latest] = await tx
      .select({ sentAt: m.sentAt, type: m.type, text: m.text })
      .from(m)
      .where(eq(m.conversationId, r.id))
      .orderBy(desc(m.sentAt))
      .limit(1);
    await tx
      .update(cv)
      .set({
        lastMessageAt: latest?.sentAt ?? null,
        lastMessagePreview: latest ? messagePreview(latest) : null,
      })
      .where(eq(cv.id, r.id));
  }
  for (const ids of chunks(plan.deleteContacts)) {
    await tx.delete(schema.contacts).where(inArray(schema.contacts.id, ids));
  }
  for (const r of plan.reverts) {
    await tx.update(schema.contacts).set(r.set).where(eq(schema.contacts.id, r.id));
  }
  await tx
    .update(schema.importBatches)
    // Desfeito, o lote não precisa mais das marcas: só o resumo fica.
    .set({
      status: "desfeita",
      undoneAt: new Date(),
      undoneBy: userId,
      undoResult: plan.summary,
      undo: EMPTY_UNDO,
    })
    .where(eq(schema.importBatches.id, batch.id));
  return plan.summary;
}

/** As últimas importações, para a tela. */
export async function listImports(tx: Tx) {
  const b = schema.importBatches;
  const creator = alias(schema.user, "creator");
  const undoer = alias(schema.user, "undoer");
  const rows = await tx
    .select({ batch: b, createdByName: creator.name, undoneByName: undoer.name })
    .from(b)
    .leftJoin(creator, eq(creator.id, b.createdBy))
    .leftJoin(undoer, eq(undoer.id, b.undoneBy))
    .orderBy(desc(b.createdAt))
    .limit(20);
  const now = Date.now();
  return rows.map(({ batch, createdByName, undoneByName }) => {
    const until = batch.createdAt.getTime() + UNDO_WINDOW_MS;
    return {
      id: batch.id,
      kind: batch.kind,
      format: batch.format,
      createdAt: batch.createdAt.toISOString(),
      createdByName,
      totals: batch.totals,
      status: batch.status,
      undoneAt: batch.undoneAt?.toISOString() ?? null,
      undoneByName,
      undoUntil: new Date(until).toISOString(),
      canUndo: batch.status === "ativa" && now <= until,
      result: batch.undoResult ?? null,
    };
  });
}
