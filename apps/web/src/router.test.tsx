import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "./lib/query-client.ts";
import { createAppRouter } from "./router.tsx";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** `/api/me` responde o que `me()` mandar; o resto da API, 404. */
function stubApi(me: () => Response | Promise<Response>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), "http://x").pathname;
      return path === "/api/me" ? me() : json({ error: "not_found" }, 404);
    }),
  );
}

function renderApp(path: string) {
  queryClient.setQueryDefaults(["me"], { retry: false });
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

afterEach(() => {
  vi.unstubAllGlobals();
  queryClient.clear();
});

describe("erro ao abrir uma página", () => {
  it("API fora do ar na checagem da sessão: tela em português com Tentar de novo", async () => {
    stubApi(() => json({ error: "internal" }, 503));
    renderApp("/");
    expect(await screen.findByText("Não deu para abrir esta página")).toBeInTheDocument();
    expect(
      screen.getByText("O servidor teve um problema. Tente de novo em instantes."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Something went wrong/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  });

  it("Tentar de novo refaz a checagem; sessão terminada (401) vai para o login", async () => {
    let status = 503;
    stubApi(() => json({ error: status === 401 ? "unauthorized" : "internal" }, status));
    const router = renderApp("/");
    const retry = await screen.findByRole("button", { name: "Tentar de novo" });
    status = 401;
    await userEvent.click(retry);
    expect(await screen.findByRole("button", { name: "Entrar" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
  });

  it("sem internet na tela de login também mostra o erro com Tentar de novo", async () => {
    stubApi(() => Promise.reject(new TypeError("Failed to fetch")));
    renderApp("/login");
    expect(
      await screen.findByText("Não foi possível falar com o servidor. Confira sua internet."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  });
});
