import { type Plan, resolveLimits } from "@nexo/shared";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Me, MemberRole } from "./features/auth/types.ts";
import type { Connection } from "./features/connections/types.ts";
import { queryClient } from "./lib/query-client.ts";
import { createAppRouter } from "./router.tsx";

const me = (role: MemberRole, plan: Plan = "premium"): Me => ({
  user: { id: "u1", name: "Rafa", email: "r@exemplo.com", role: "user", twoFactorEnabled: false },
  organization: {
    id: "o1",
    name: "Clínica",
    slug: "clinica",
    plan,
    limits: resolveLimits(plan, null),
    timezone: "America/Sao_Paulo",
    logoUrl: null,
  },
  membership: { role },
});

const connection: Connection = {
  id: "c1",
  instanceName: "clinica-vendas",
  provider: "uazapi",
  phone: "+5551999990000",
  profileName: null,
  status: "disconnected",
  lastEventAt: null,
  readOnly: false,
};

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

/** `/api/me` e as conexões respondem; o resto da API fica carregando para sempre. */
function stubApi(session: Me) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), "http://x").pathname;
      if (path === "/api/me") return json(session);
      if (path === "/api/org/connections") return json([connection]);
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
  return router;
}

const submenu = () => screen.findByRole("navigation", { name: "WhatsApp" });
const labels = (nav: HTMLElement) =>
  within(nav)
    .getAllByRole("link")
    .map((l) => l.textContent);

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  queryClient.clear();
});

describe("submenu WhatsApp", () => {
  it("admin: a barra principal abre o WhatsApp nas Conversas, com os quatro módulos", async () => {
    stubApi(me("admin"));
    const router = renderApp("/funil");
    const [principal] = await screen.findAllByRole("navigation", { name: "Principal" });
    expect(screen.queryByRole("navigation", { name: "WhatsApp" })).toBeNull();

    await userEvent.click(within(principal as HTMLElement).getByRole("link", { name: "WhatsApp" }));
    expect(router.state.location.pathname).toBe("/caixa");
    const nav = await submenu();
    expect(labels(nav)).toEqual(["Conversas", "Agentes de IA", "Conexões", "Importação"]);
    expect(within(nav).getByRole("link", { name: "Conversas" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Conversas" })).toBeInTheDocument();
  });

  it("usuário comum só tem as Conversas, então o submenu não ocupa a tela", async () => {
    stubApi(me("usuario"));
    renderApp("/caixa");
    expect(await screen.findByRole("heading", { level: 1, name: "Conversas" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "WhatsApp" })).toBeNull();
  });

  it("usuário comum que abre Conexões pelo endereço vê o aviso, não a tela", async () => {
    stubApi(me("usuario"));
    renderApp("/whatsapp/conexoes");
    expect(await screen.findByText("Só quem é admin abre esta parte")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Números de WhatsApp" })).toBeNull();
  });

  it("Conexões abre dentro do WhatsApp e mostra o número pela Orkesio", async () => {
    stubApi(me("admin"));
    renderApp("/whatsapp/conexoes");
    const lista = await screen.findByRole("list", { name: "Números de WhatsApp" });
    expect(within(lista).getByText("Orkesio")).toBeInTheDocument();
    expect(within(await submenu()).getByRole("link", { name: "Conexões" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("heading", { level: 1, name: "Conexões" })).toBeInTheDocument();
  });

  it("Importação abre dentro do WhatsApp, só para admin", async () => {
    stubApi(me("admin"));
    renderApp("/whatsapp/importar");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Importação" }),
    ).toBeInTheDocument();
    expect(within(await submenu()).getByRole("link", { name: "Importação" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("tab", { name: "Contatos" })).toHaveAttribute("aria-selected", "true");
  });

  it("usuário comum que abre Importação pelo endereço vê o aviso, não a tela", async () => {
    stubApi(me("usuario"));
    renderApp("/whatsapp/importar");
    expect(await screen.findByText("Só quem é admin abre esta parte")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Contatos" })).toBeNull();
  });

  it("plano sem API de agentes: o módulo continua no menu e explica o plano", async () => {
    stubApi(me("admin", "essencial"));
    renderApp("/whatsapp/agentes");
    expect(
      await screen.findByText("A API de agentes não faz parte do plano Essencial."),
    ).toBeInTheDocument();
  });

  it("/whatsapp leva para as Conversas", async () => {
    stubApi(me("admin"));
    const router = renderApp("/whatsapp");
    await submenu();
    expect(router.state.location.pathname).toBe("/caixa");
  });

  it("número caído: o aviso leva o admin para Conexões dentro do WhatsApp", async () => {
    stubApi(me("admin"));
    renderApp("/caixa");
    expect(await screen.findByRole("link", { name: "Reconectar" })).toHaveAttribute(
      "href",
      "/whatsapp/conexoes",
    );
  });

  it("dentro de uma conversa o submenu continua marcando Conversas", async () => {
    stubApi(me("admin"));
    renderApp("/caixa/abc");
    expect(within(await submenu()).getByRole("link", { name: "Conversas" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});
