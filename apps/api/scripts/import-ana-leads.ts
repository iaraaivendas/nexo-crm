/**
 * Carga inicial: lê um JSON (lista) ou CSV (com cabeçalho) exportado do estado dos
 * leads da Ana e posta cada linha em POST /api/v1/agent/leads, da mais antiga para a
 * mais nova, com o `atualizado_em` original. Contatos e cards entram com essa data.
 *
 * A API aceita 120 eventos por minuto por agente, e a Ana usa a mesma cota. A carga vai a
 * 60 por minuto (sobra metade para a Ana) e, se receber 429, espera o Retry-After e reenvia.
 *
 * Uso:
 *   pnpm --filter @nexo/api import:ana --file leads.csv --url https://crm.exemplo.com --key nexo_...
 *   (--por-minuto 30 deixa a carga mais lenta)
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { type AgentLeadEvent, AgentLeadEventSchema } from "@nexo/shared";

export interface ImportResult {
  sent: number;
  rejected: { line: number; reason: string }[];
}

/** CSV simples com aspas duplas (o que Postgres e planilhas exportam). */
export function parseCsv(content: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (quoted) {
      if (ch === '"' && content[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && content[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== "")) rows.push(row);
  const [header, ...body] = rows;
  if (!header) return [];
  return body.map((cells) => Object.fromEntries(header.map((h, i) => [h.trim(), cells[i] ?? ""])));
}

const BOOLEAN_FIELDS = ["em_handoff", "opt_in_followup"] as const;

/** Linha crua → evento (CSV vem tudo texto; vazio vira ausente). */
function toEventInput(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === "" || value === null || value === undefined) continue;
    out[key] = value;
  }
  for (const key of BOOLEAN_FIELDS) {
    if (typeof out[key] === "string")
      out[key] = ["true", "t", "1", "sim"].includes(String(out[key]).toLowerCase());
  }
  for (const key of ["handoff", "campos"]) {
    if (typeof out[key] === "string") out[key] = JSON.parse(String(out[key]));
  }
  if (!out.event_id && out.telefone && out.atualizado_em) {
    out.event_id = `carga-${out.telefone}-${out.atualizado_em}`;
  }
  return out;
}

/** Valida e ordena do mais antigo para o mais novo; linhas inválidas voltam com o motivo. */
export function prepareEvents(rows: Record<string, unknown>[]) {
  const events: AgentLeadEvent[] = [];
  const rejected: ImportResult["rejected"] = [];
  rows.forEach((raw, index) => {
    const parsed = AgentLeadEventSchema.safeParse(toEventInput(raw));
    if (parsed.success) events.push(parsed.data);
    else {
      rejected.push({
        line: index + 1,
        reason: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      });
    }
  });
  events.sort((a, b) => Date.parse(a.atualizado_em) - Date.parse(b.atualizado_em));
  return { events, rejected };
}

export function readRows(path: string): Record<string, unknown>[] {
  const content = readFileSync(path, "utf8");
  if (path.toLowerCase().endsWith(".csv")) return parseCsv(content);
  const data = JSON.parse(content) as unknown;
  if (!Array.isArray(data)) throw new Error("o JSON precisa ser uma lista de leads");
  return data as Record<string, unknown>[];
}

export const DEFAULT_PER_MINUTE = 60;
/** Quantas vezes o mesmo lead é reenviado depois de 429 antes de virar recusado. */
const MAX_RATE_LIMIT_RETRIES = 5;

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Segundos do Retry-After em ms; sem o cabeçalho (ou inválido), espera um minuto. */
function retryAfterMs(res: Response): number {
  const seconds = Number(res.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60_000;
}

/**
 * Posta um a um, na ordem, em `perMinute` por minuto; 429 espera o Retry-After e reenvia.
 * Para na primeira recusa de chave ou plano (401/403).
 */
export async function importLeads(
  rows: Record<string, unknown>[],
  options: {
    url: string;
    key: string;
    fetch?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
    perMinute?: number;
  },
): Promise<ImportResult> {
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? wait;
  const gap = Math.ceil(60_000 / (options.perMinute ?? DEFAULT_PER_MINUTE));
  const { events, rejected } = prepareEvents(rows);
  let sent = 0;
  for (const [index, event] of events.entries()) {
    if (index > 0) await sleep(gap);
    const post = () =>
      doFetch(`${options.url.replace(/\/+$/, "")}/api/v1/agent/leads`, {
        method: "POST",
        headers: { authorization: `Bearer ${options.key}`, "content-type": "application/json" },
        body: JSON.stringify(event),
      });
    let res = await post();
    for (let retry = 0; res.status === 429 && retry < MAX_RATE_LIMIT_RETRIES; retry++) {
      await sleep(retryAfterMs(res));
      res = await post();
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`a API recusou a chave (${res.status}): ${await res.text()}`);
    }
    if (res.status === 202) sent++;
    else
      rejected.push({
        line: 0,
        reason: `${event.telefone}: HTTP ${res.status} ${await res.text()}`,
      });
  }
  return { sent, rejected };
}

async function main() {
  // `pnpm … import:ana -- --file x` repassa o `--`; ele não é argumento.
  const args = process.argv.slice(2).filter((arg, i) => !(i === 0 && arg === "--"));
  const { values } = parseArgs({
    args,
    options: {
      file: { type: "string" },
      url: { type: "string" },
      key: { type: "string" },
      "por-minuto": { type: "string" },
    },
  });
  const key = values.key ?? process.env.NEXO_AGENT_KEY;
  const perMinute = Number(values["por-minuto"] ?? DEFAULT_PER_MINUTE);
  if (!values.file || !values.url || !key || !(perMinute > 0 && perMinute <= 120)) {
    console.error(
      "uso: --file leads.csv|leads.json --url https://… --key nexo_… (ou NEXO_AGENT_KEY) [--por-minuto 1 a 120; padrão 60]",
    );
    process.exit(1);
  }
  // O pnpm roda o script dentro de apps/api; o arquivo é relativo a onde o comando foi digitado.
  const file = resolve(process.env.INIT_CWD ?? process.cwd(), values.file);
  const result = await importLeads(readRows(file), { url: values.url, key, perMinute });
  console.log(`enviados: ${result.sent}; recusados: ${result.rejected.length}`);
  for (const r of result.rejected) console.log(`  linha ${r.line}: ${r.reason}`);
}

if (process.argv[1]?.endsWith("import-ana-leads.ts")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
