import type { LimitKey, Plan } from "@nexo/shared";

/** Erro de uma chamada à API: guarda o status HTTP e o corpo devolvido (JSON quando houver). */
export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown) {
    super(`Falha na API (${status})`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

/** `requiredPlan` é nulo quando nenhum plano comporta (só um ajuste da conta resolve). */
export type PlanLimitBody = { error: "plan_limit"; limit: LimitKey; requiredPlan: Plan | null };

export type ApiInit = Omit<RequestInit, "body"> & { body?: BodyInit | null; json?: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

/** `403 { error: "plan_limit", limit, requiredPlan }` devolvido quando o plano não comporta a ação. */
export function isPlanLimitError(e: unknown): e is ApiError & { body: PlanLimitBody } {
  return (
    e instanceof ApiError &&
    e.status === 403 &&
    isRecord(e.body) &&
    e.body.error === "plan_limit" &&
    typeof e.body.limit === "string" &&
    (typeof e.body.requiredPlan === "string" || e.body.requiredPlan === null)
  );
}

/** Código de erro da API (`{ error: "..." }`) ou do Better Auth (`{ code: "..." }`). */
export function apiErrorCode(e: unknown): string | null {
  if (!(e instanceof ApiError) || !isRecord(e.body)) return null;
  const { error, code } = e.body;
  if (typeof error === "string") return error;
  if (typeof code === "string") return code;
  return null;
}

/** `422 { error: "validation", issues: [{ path, message }] }` → primeira mensagem de cada campo. */
export function validationIssues(e: unknown): Record<string, string> {
  if (!(e instanceof ApiError) || e.status !== 422 || !isRecord(e.body)) return {};
  const { issues } = e.body;
  if (!Array.isArray(issues)) return {};
  const out: Record<string, string> = {};
  for (const i of issues) {
    if (!isRecord(i) || !Array.isArray(i.path) || typeof i.message !== "string") continue;
    const key = String(i.path[0] ?? "");
    if (!(key in out)) out[key] = i.message;
  }
  return out;
}

async function parseBody(res: Response): Promise<unknown> {
  if (res.status === 204) return null;
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * Chama a API do Nexo com o cookie de sessão. `json` vira corpo JSON; `body` aceita FormData.
 * Lança `ApiError { status, body }` em qualquer resposta fora de 2xx.
 */
export async function apiFetch<T>(path: string, init: ApiInit = {}): Promise<T> {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  let body = rest.body;
  if (json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(json);
  }
  if (!headers.has("accept")) headers.set("accept", "application/json");

  const request: RequestInit = { ...rest, headers, body, credentials: "include" };

  let res: Response;
  if (import.meta.env.VITE_MOCKS === "1") {
    const { mockFetch } = await import("../mocks/router.ts");
    res = await mockFetch(path, request);
  } else {
    res = await fetch(path, request);
  }

  const data = await parseBody(res);
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

/** Monta a query string ignorando valores vazios. */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "" || v === false) continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}
