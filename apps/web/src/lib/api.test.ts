import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch, isPlanLimitError, validationIssues } from "./api.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(status: number, body: unknown) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(body === null ? null : JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("apiFetch", () => {
  it("devolve o JSON e envia o cookie de sessão", async () => {
    const fetchMock = stubFetch(200, { ok: true });
    await expect(apiFetch("/api/me")).resolves.toEqual({ ok: true });
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.credentials).toBe("include");
  });

  it("serializa `json` no corpo com content-type", async () => {
    const fetchMock = stubFetch(201, { id: "1" });
    await apiFetch("/api/org/pipelines", { method: "POST", json: { name: "Vendas" } });
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.body).toBe(JSON.stringify({ name: "Vendas" }));
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
  });

  it("lança ApiError com status e corpo quando a resposta não é 2xx", async () => {
    stubFetch(404, { error: "not_found" });
    const error = await apiFetch("/api/org/contacts/x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(404);
    expect((error as ApiError).body).toEqual({ error: "not_found" });
  });
});

describe("isPlanLimitError", () => {
  it("reconhece o 403 plan_limit", () => {
    const e = new ApiError(403, {
      error: "plan_limit",
      limit: "pipelines",
      requiredPlan: "profissional",
    });
    expect(isPlanLimitError(e)).toBe(true);
  });

  it("aceita requiredPlan nulo (nenhum plano comporta)", () => {
    const e = new ApiError(403, { error: "plan_limit", limit: "users", requiredPlan: null });
    expect(isPlanLimitError(e)).toBe(true);
  });

  it("recusa outros erros", () => {
    expect(isPlanLimitError(new ApiError(403, { error: "forbidden" }))).toBe(false);
    expect(
      isPlanLimitError(
        new ApiError(409, { error: "plan_limit", limit: "users", requiredPlan: "premium" }),
      ),
    ).toBe(false);
    expect(isPlanLimitError(new Error("x"))).toBe(false);
    expect(isPlanLimitError(null)).toBe(false);
  });
});

describe("validationIssues", () => {
  it("mapeia o 422 para mensagem por campo (a primeira de cada um)", () => {
    const e = new ApiError(422, {
      error: "validation",
      issues: [
        { path: ["phone"], message: "Telefone inválido. Use DDD e número." },
        { path: ["phone"], message: "outra" },
        { path: ["name"], message: "Informe o nome" },
      ],
    });
    expect(validationIssues(e)).toEqual({
      phone: "Telefone inválido. Use DDD e número.",
      name: "Informe o nome",
    });
  });
  it("devolve vazio para outros erros", () => {
    expect(validationIssues(new ApiError(409, { error: "duplicate" }))).toEqual({});
    expect(validationIssues(new Error("x"))).toEqual({});
  });
});
