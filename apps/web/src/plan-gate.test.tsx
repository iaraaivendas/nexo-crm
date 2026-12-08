import { resolveLimits } from "@nexo/shared";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Me } from "./features/auth/types.ts";
import { queryClient } from "./lib/query-client.ts";
import { createAppRouter } from "./router.tsx";

const me: Me = {
  user: {
    id: "u1",
    name: "Admin",
    email: "admin@exemplo.com",
    role: "user",
    twoFactorEnabled: false,
  },
  organization: {
    id: "o1",
    name: "Clínica",
    slug: "clinica",
    plan: "essencial",
    limits: resolveLimits("essencial", null),
    timezone: "America/Sao_Paulo",
    logoUrl: null,
  },
  membership: { role: "admin" },
};

/** `/api/me` responde; o resto da API fica carregando para sempre. */
function stubSlowApi() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), "http://x").pathname;
      if (path === "/api/me") {
        return new Response(JSON.stringify(me), {
          headers: { "content-type": "application/json" },
        });
      }
      return new Promise<Response>(() => {});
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
}

// jsdom não implementa scrollIntoView (a navegação das configurações rola até a aba ativa).
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  queryClient.clear();
});

describe("limite do plano enquanto a lista carrega", () => {
  it("Time: Convidar pessoa não abre o convite sem saber se há vaga", async () => {
    stubSlowApi();
    renderApp("/configuracoes/time");
    await userEvent.click(await screen.findByRole("button", { name: "Convidar pessoa" }));
    expect(screen.queryByRole("dialog", { name: "Convidar pessoa" })).toBeNull();
  });

  it("Funis: Novo pipeline não abre o cadastro sem saber quantos funis há", async () => {
    stubSlowApi();
    renderApp("/configuracoes/funis");
    await userEvent.click(await screen.findByRole("button", { name: "Novo pipeline" }));
    expect(screen.queryByRole("dialog", { name: "Novo pipeline" })).toBeNull();
  });
});
