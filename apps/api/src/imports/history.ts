import { createHash } from "node:crypto";
import * as schema from "@nexo/db";
import { messagePreview, type Tx } from "@nexo/db";
import {
  localToUtc,
  normalizePhone,
  parseCsvTable,
  parseImportDateTime,
  parseWhatsappExport,
} from "@nexo/shared";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { z } from "zod";
import { Invalid, NotFound } from "../lib/errors.ts";
import { type ImportRecorder, importedRaw } from "./undo.ts";

/** O navegador manda o texto do arquivo; acima disso, a tela pede para dividir. */
export const MAX_IMPORT_CONTENT = 5 * 1024 * 1024;
export const MAX_HISTORY_MESSAGES = 50_000;
const MAX_TEXT = 10_000;
/** Mensagem que chegou pelo WhatsApp e a mesma linha do arquivo: mesmo sentido e texto, até 2 min. */
const MATCH_WINDOW_MS = 2 * 60_000;
const HIDDEN_MEDIA = "(mídia não incluída na exportação)";

export const historyBodySchema = z.discriminatedUnion("format", [
  z.object({
    format: z.literal("whatsapp"),
    content: z.string().max(MAX_IMPORT_CONTENT),
    contactId: z.uuid(),
    connectionId: z.uuid(),
    /** Nome que, no arquivo, é a clínica: as mensagens dele saem; as do outro chegam. */
    clinicAuthor: z.string().trim().min(1).max(200),
  }),
  z.object({
    format: z.literal("csv"),
    content: z.string().max(MAX_IMPORT_CONTENT),
    connectionId: z.uuid(),
    /** Valores da coluna `autor` que são o contato (ex.: "lead"); o resto é a clínica. */
    contactAuthors: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
  }),
]);
export type HistoryBody = z.infer<typeof historyBodySchema>;

export interface HistoryTotals {
  novas: number;
  /** Já importadas antes ou já recebidas pelo WhatsApp. */
  repetidas: number;
  /** Avisos do sistema ignorados (criptografia, mensagem apagada…). */
  sistema: number;
  recusadas: number;
}

export interface HistoryPreview {
  totals: HistoryTotals;
  conversations: { novas: number; existentes: number };
  contactsToCreate: number;
  refused: { line: number; reason: string }[];
}

interface Line {
  line: number;
  /** Telefone normalizado (CSV) ou o contato escolhido na tela (.txt). */
  phone: string | null;
  at: Date;
  direction: "in" | "out";
  author: schema.MessageAuthor;
  text: string;
  media: boolean;
}

interface Parsed {
  lines: Line[];
  system: number;
  refused: { line: number; reason: string }[];
}

function parseWhatsapp(body: Extract<HistoryBody, { format: "whatsapp" }>, timeZone: string) {
  const file = parseWhatsappExport(body.content);
  if (!file.authors.includes(body.clinicAuthor)) {
    throw Invalid(["clinicAuthor"], "Esse nome não aparece no arquivo");
  }
  if (file.authors.length > 2) {
    throw Invalid(
      ["content"],
      "A conversa tem mais de duas pessoas: importe só conversas individuais",
    );
  }
  const refused = [...file.invalid];
  const lines: Line[] = [];
  for (const e of file.entries) {
    const text = e.media ? HIDDEN_MEDIA : e.text;
    if (text.length > MAX_TEXT) {
      refused.push({ line: e.line, reason: "Mensagem com mais de 10.000 letras" });
      continue;
    }
    const out = e.author === body.clinicAuthor;
    lines.push({
      line: e.line,
      phone: null,
      at: localToUtc(e.at, timeZone),
      direction: out ? "out" : "in",
      author: out ? "team_phone" : "contact",
      text,
      media: e.media,
    });
  }
  return { lines, system: file.system, refused } satisfies Parsed;
}

async function parseCsv(
  tx: Tx,
  body: Extract<HistoryBody, { format: "csv" }>,
  timeZone: string,
): Promise<Parsed> {
  const table = parseCsvTable(body.content);
  const headers = table.headers.map((h) => h.toLowerCase());
  const col = Object.fromEntries(
    ["telefone", "data", "autor", "texto"].map((name) => [name, headers.indexOf(name)]),
  ) as Record<"telefone" | "data" | "autor" | "texto", number>;
  if (Object.values(col).some((i) => i < 0)) {
    throw Invalid(["content"], "O CSV precisa das colunas telefone, data, autor e texto");
  }
  const contactAuthors = new Set(body.contactAuthors.map((a) => a.toLowerCase()));
  const agentRows = await tx
    .select({ id: schema.agents.id, name: schema.agents.name })
    .from(schema.agents);
  const agentsByName = new Map(agentRows.map((a) => [a.name.trim().toLowerCase(), a.id]));

  const lines: Line[] = [];
  const refused: { line: number; reason: string }[] = [];
  for (const { line, cells } of table.rows) {
    const get = (i: number) => (cells[i] ?? "").trim();
    const rawPhone = get(col.telefone);
    if (!rawPhone) {
      refused.push({ line, reason: "Sem telefone" });
      continue;
    }
    const phone = normalizePhone(rawPhone);
    if (!phone) {
      refused.push({ line, reason: "Telefone inválido" });
      continue;
    }
    const at = parseImportDateTime(get(col.data), timeZone);
    if (!at) {
      refused.push({ line, reason: "Data inválida" });
      continue;
    }
    const text = (cells[col.texto] ?? "").replace(/\r\n?/g, "\n").trim();
    if (!text) {
      refused.push({ line, reason: "Sem texto" });
      continue;
    }
    if (text.length > MAX_TEXT) {
      refused.push({ line, reason: "Mensagem com mais de 10.000 letras" });
      continue;
    }
    const autor = get(col.autor).toLowerCase();
    const inbound = contactAuthors.has(autor);
    const agentId = agentsByName.get(autor);
    lines.push({
      line,
      phone,
      at,
      direction: inbound ? "in" : "out",
      author: inbound ? "contact" : agentId ? `agent:${agentId}` : "team_phone",
      text,
      media: false,
    });
  }
  return { lines, system: 0, refused };
}

interface Target {
  phone: string | null;
  contactId: string | null;
  conversation: typeof schema.conversations.$inferSelect | null;
  lines: Line[];
}

/**
 * Separa as linhas que já estão na conversa (importadas antes ou recebidas pelo WhatsApp):
 * cada mensagem existente cobre no máximo uma linha, a mais próxima no tempo, até 2 minutos.
 */
async function freshLines(tx: Tx, conversationId: string, lines: Line[]): Promise<Line[]> {
  if (!lines.length) return [];
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const l of lines) {
    min = Math.min(min, l.at.getTime());
    max = Math.max(max, l.at.getTime());
  }
  const from = new Date(min - MATCH_WINDOW_MS);
  const to = new Date(max + MATCH_WINDOW_MS);
  const m = schema.messages;
  const existing = await tx
    .select({ id: m.id, direction: m.direction, type: m.type, text: m.text, sentAt: m.sentAt })
    .from(m)
    .where(and(eq(m.conversationId, conversationId), gte(m.sentAt, from), lte(m.sentAt, to)));
  return pickFreshLines(lines, existing);
}

/** Linha do arquivo, no que importa para achar a mesma mensagem na conversa. */
export type MatchLine = Pick<Line, "at" | "direction" | "text" | "media">;
export interface ExistingMessage {
  id: string;
  direction: string;
  type: string;
  text: string | null;
  sentAt: Date;
}

/** Grupo em que a linha procura: mesmo sentido e texto, ou mesmo sentido e mídia. */
const lineKey = (l: MatchLine) =>
  l.media ? `${l.direction}\u0000m` : `${l.direction}\u0000t${l.text}`;
/**
 * Os grupos em que a mensagem pode cobrir uma linha: texto igual (sem espaço no fim) no mesmo
 * sentido; e, se for foto, áudio etc. ou o aviso de mídia oculta, também o grupo da mídia.
 */
function messageKeys(m: ExistingMessage): string[] {
  const keys = [`${m.direction}\u0000t${(m.text ?? "").trim()}`];
  if (m.type !== "text" || m.text === HIDDEN_MEDIA) keys.push(`${m.direction}\u0000m`);
  return keys;
}

/**
 * Mensagens de um grupo em ordem de tempo, com a busca da mais próxima ainda livre em tempo
 * quase constante (ponteiros para a próxima livre à direita e à esquerda).
 */
class MatchGroup {
  private readonly next: Int32Array;
  private readonly prev: Int32Array;
  constructor(private readonly slots: { t: number; id: string }[]) {
    this.next = Int32Array.from({ length: slots.length + 1 }, (_, i) => i);
    this.prev = Int32Array.from({ length: slots.length + 1 }, (_, i) => i);
  }
  /** Menor posição livre >= i (o tamanho do grupo quando não há). */
  private right(i: number): number {
    let r = i;
    while (this.next[r] !== r) r = this.next[r] ?? r;
    for (let k = i; this.next[k] !== r; ) {
      const step = this.next[k] ?? r;
      this.next[k] = r;
      k = step;
    }
    return r;
  }
  /** Maior posição livre <= i (-1 quando não há). `prev` é deslocado em uma casa. */
  private left(i: number): number {
    let r = i + 1;
    while (this.prev[r] !== r) r = this.prev[r] ?? r;
    for (let k = i + 1; this.prev[k] !== r; ) {
      const step = this.prev[k] ?? r;
      this.prev[k] = r;
      k = step;
    }
    return r - 1;
  }
  /** Ocupa a mensagem livre mais próxima de `t`, até 2 minutos; pula as que outro grupo já usou. */
  take(t: number, used: Set<string>): string | null {
    const { slots } = this;
    let lo = 0;
    let hi = slots.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((slots[mid]?.t ?? 0) < t) lo = mid + 1;
      else hi = mid;
    }
    for (;;) {
      const r = this.right(lo);
      const l = this.left(lo - 1);
      const dr = r < slots.length ? (slots[r]?.t ?? 0) - t : Number.POSITIVE_INFINITY;
      const dl = l >= 0 ? t - (slots[l]?.t ?? 0) : Number.POSITIVE_INFINITY;
      if (Math.min(dl, dr) > MATCH_WINDOW_MS) return null;
      const pick = dl <= dr ? l : r;
      this.next[pick] = pick + 1;
      this.prev[pick + 1] = pick;
      const id = slots[pick]?.id ?? "";
      if (!used.has(id)) return id;
    }
  }
}

/**
 * As linhas que ainda não estão na conversa, na ordem do tempo. Cada mensagem que já existe
 * cobre no máximo uma linha: a mais próxima no tempo, até 2 minutos. Cresce como n·log n, para
 * que reimportar um arquivo grande não trave o servidor.
 */
export function pickFreshLines<L extends MatchLine>(lines: L[], existing: ExistingMessage[]): L[] {
  const slotsByKey = new Map<string, { t: number; id: string }[]>();
  for (const m of existing) {
    for (const key of messageKeys(m)) {
      const slots = slotsByKey.get(key);
      const slot = { t: m.sentAt.getTime(), id: m.id };
      if (slots) slots.push(slot);
      else slotsByKey.set(key, [slot]);
    }
  }
  const groups = new Map<string, MatchGroup>();
  for (const [key, slots] of slotsByKey) {
    groups.set(key, new MatchGroup(slots.sort((a, b) => a.t - b.t)));
  }
  const used = new Set<string>();
  const fresh: L[] = [];
  for (const line of [...lines].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const id = groups.get(lineKey(line))?.take(line.at.getTime(), used) ?? null;
    if (id) used.add(id);
    else fresh.push(line);
  }
  return fresh;
}

async function resolveTargets(tx: Tx, body: HistoryBody, parsed: Parsed): Promise<Target[]> {
  const [connection] = await tx
    .select({ id: schema.whatsappConnections.id })
    .from(schema.whatsappConnections)
    .where(eq(schema.whatsappConnections.id, body.connectionId));
  if (!connection) throw NotFound();
  const cv = schema.conversations;
  const conversationOf = async (contactId: string) => {
    const [c] = await tx
      .select()
      .from(cv)
      .where(and(eq(cv.contactId, contactId), eq(cv.connectionId, body.connectionId)));
    return c ?? null;
  };

  if (body.format === "whatsapp") {
    const [contact] = await tx
      .select({ id: schema.contacts.id })
      .from(schema.contacts)
      .where(eq(schema.contacts.id, body.contactId));
    if (!contact) throw NotFound();
    return [
      {
        phone: null,
        contactId: contact.id,
        conversation: await conversationOf(contact.id),
        lines: parsed.lines,
      },
    ];
  }

  const byPhone = new Map<string, Line[]>();
  for (const l of parsed.lines) {
    const phone = l.phone ?? "";
    const list = byPhone.get(phone);
    if (list) list.push(l);
    else byPhone.set(phone, [l]);
  }
  const phones = [...byPhone.keys()];
  const contacts = new Map<string, string>();
  for (let i = 0; i < phones.length; i += 1000) {
    const rows = await tx
      .select({ id: schema.contacts.id, phone: schema.contacts.phone })
      .from(schema.contacts)
      .where(inArray(schema.contacts.phone, phones.slice(i, i + 1000)));
    for (const r of rows) if (r.phone) contacts.set(r.phone, r.id);
  }
  const targets: Target[] = [];
  for (const [phone, lines] of byPhone) {
    const contactId = contacts.get(phone) ?? null;
    targets.push({
      phone,
      contactId,
      conversation: contactId ? await conversationOf(contactId) : null,
      lines,
    });
  }
  return targets;
}

async function parse(tx: Tx, body: HistoryBody, timeZone: string): Promise<Parsed> {
  const parsed =
    body.format === "whatsapp" ? parseWhatsapp(body, timeZone) : await parseCsv(tx, body, timeZone);
  if (parsed.lines.length > MAX_HISTORY_MESSAGES) {
    throw Invalid(["content"], `O arquivo passa de ${MAX_HISTORY_MESSAGES} mensagens`);
  }
  parsed.refused.sort((a, b) => a.line - b.line);
  return parsed;
}

/** O que a importação faria, sem gravar. */
export async function previewHistory(
  tx: Tx,
  body: HistoryBody,
  timeZone: string,
): Promise<HistoryPreview> {
  const parsed = await parse(tx, body, timeZone);
  const targets = await resolveTargets(tx, body, parsed);
  let novas = 0;
  for (const t of targets) {
    novas += t.conversation
      ? (await freshLines(tx, t.conversation.id, t.lines)).length
      : t.lines.length;
  }
  return {
    totals: {
      novas,
      repetidas: parsed.lines.length - novas,
      sistema: parsed.system,
      recusadas: parsed.refused.length,
    },
    conversations: {
      novas: targets.filter((t) => !t.conversation).length,
      existentes: targets.filter((t) => t.conversation).length,
    },
    contactsToCreate: targets.filter((t) => !t.contactId).length,
    refused: parsed.refused,
  };
}

/** Chave estável da mensagem importada: reimportar o mesmo arquivo dá a mesma chave. */
function importKey(conversationId: string, line: Line, ordinal: number) {
  const hash = createHash("sha256")
    .update([conversationId, line.direction, line.at.toISOString(), line.text, ordinal].join("\n"))
    .digest("hex")
    .slice(0, 40);
  return `importado:${hash}`;
}

/**
 * Grava o histórico. Mensagem importada não deixa a conversa não lida nem aguardando, não cria
 * card, não toca som (nada é publicado no tempo real) e não envia WhatsApp. Conversa nova
 * nasce resolvida; ela reabre quando o contato escrever. O lote anota o que foi criado, e
 * cada mensagem leva o id do lote em `raw.lote`, para poder desfazer.
 */
export async function importHistory(
  tx: Tx,
  orgId: string,
  body: HistoryBody,
  timeZone: string,
  recorder: ImportRecorder,
): Promise<HistoryTotals> {
  const parsed = await parse(tx, body, timeZone);
  const targets = await resolveTargets(tx, body, parsed);
  const cv = schema.conversations;
  let novas = 0;
  for (const t of targets) {
    let contactId = t.contactId;
    if (!contactId && t.phone) {
      const [created] = await tx
        .insert(schema.contacts)
        .values({ organizationId: orgId, name: t.phone, phone: t.phone, origin: "importacao" })
        .onConflictDoNothing()
        .returning();
      if (created) recorder.createdContact(created);
      const [c] = created
        ? [created]
        : await tx
            .select({ id: schema.contacts.id })
            .from(schema.contacts)
            .where(eq(schema.contacts.phone, t.phone));
      contactId = c?.id ?? null;
    }
    if (!contactId) continue;

    let conversation = t.conversation;
    const fresh = conversation ? await freshLines(tx, conversation.id, t.lines) : t.lines;
    if (!fresh.length) continue;
    const last = fresh.reduce((a, b) => (b.at.getTime() >= a.at.getTime() ? b : a));
    const preview = messagePreview({ type: "text", text: last.text });
    if (!conversation) {
      const [created] = await tx
        .insert(cv)
        .values({
          organizationId: orgId,
          contactId,
          connectionId: body.connectionId,
          status: "resolvida",
          resolvedAt: new Date(),
          lastMessageAt: last.at,
          lastMessagePreview: preview,
        })
        .onConflictDoNothing()
        .returning();
      const [found] = created
        ? [created]
        : await tx
            .select()
            .from(cv)
            .where(and(eq(cv.contactId, contactId), eq(cv.connectionId, body.connectionId)));
      if (!found) continue;
      conversation = found;
      recorder.conversation(found.id, Boolean(created), created ? last.at : null);
    } else if (!conversation.lastMessageAt || last.at > conversation.lastMessageAt) {
      await tx
        .update(cv)
        .set({ lastMessageAt: last.at, lastMessagePreview: preview })
        .where(eq(cv.id, conversation.id));
      recorder.conversation(conversation.id, false, last.at);
    } else {
      recorder.conversation(conversation.id, false, null);
    }

    const conversationId = conversation.id;
    const ordinals = new Map<string, number>();
    const values = fresh.map((line) => {
      const k = `${line.direction}|${line.at.toISOString()}|${line.text}`;
      const ordinal = ordinals.get(k) ?? 0;
      ordinals.set(k, ordinal + 1);
      return {
        organizationId: orgId,
        conversationId,
        connectionId: body.connectionId,
        waMessageId: importKey(conversationId, line, ordinal),
        direction: line.direction,
        author: line.author,
        type: "text" as const,
        text: line.text,
        status: line.direction === "out" ? ("enviada" as const) : null,
        sentAt: line.at,
        raw: importedRaw(body.format, recorder.id),
      };
    });
    for (let i = 0; i < values.length; i += 500) {
      const inserted = await tx
        .insert(schema.messages)
        .values(values.slice(i, i + 500))
        .onConflictDoNothing()
        .returning({ id: schema.messages.id });
      novas += inserted.length;
    }
  }
  return {
    novas,
    repetidas: parsed.lines.length - novas,
    sistema: parsed.system,
    recusadas: parsed.refused.length,
  };
}
