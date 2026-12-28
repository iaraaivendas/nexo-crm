import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { secretFromTotpUri } from "./features/auth/two-factor.ts";
import { queryClient } from "./lib/query-client.ts";
import { createAppRouter } from "./router.tsx";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Handler = (body: Record<string, unknown>) => Response | Promise<Response>;

/** Cada caminho da API responde pelo seu handler; o resto, 404. Devolve os caminhos chamados. */
function stubApi(routes: Record<string, Handler>) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), "http://x").pathname;
      calls.push(path);
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
      const handler = routes[path];
      return handler ? handler(body) : json({ error: "not_found" }, 404);
    }),
  );
  return calls;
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

const superadminMe = (twoFactorEnabled: boolean) => ({
  user: {
    id: "u_matheus",
    name: "Matheus",
    email: "matheus@exemplo.com",
    role: "superadmin",
    twoFactorEnabled,
  },
  organization: null,
  membership: null,
  impersonating: false,
});

const TOTP_URI =
  "otpauth://totp/Nexo%20CRM:matheus%40exemplo.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Nexo%20CRM&digits=6&period=30";
const BACKUP_CODES = Array.from({ length: 10 }, (_, i) => `ABCDE-1234${i}`);

/** Login com segundo fator: a senha devolve o pedido de código; o código certo abre a sessão. */
function stubLogin(extra: Record<string, Handler> = {}) {
  let me: unknown = null;
  const signedIn = () => {
    me = superadminMe(true);
    return json({ token: "t", user: {} });
  };
  const calls = stubApi({
    "/api/me": () => (me ? json(me) : json({ error: "unauthorized" }, 401)),
    "/api/auth/sign-in/email": () => json({ twoFactorRedirect: true, twoFactorMethods: ["totp"] }),
    "/api/auth/two-factor/verify-totp": (body) =>
      body.code === "123456"
        ? signedIn()
        : json({ code: "INVALID_CODE", message: "Invalid code" }, 401),
    "/api/auth/two-factor/verify-backup-code": (body) =>
      body.code === "ABCDE-12340"
        ? signedIn()
        : json({ code: "INVALID_BACKUP_CODE", message: "Invalid backup code" }, 401),
    "/api/superadmin/organizations": () => json([]),
    ...extra,
  });
  return calls;
}

async function submitPassword() {
  await userEvent.type(await screen.findByLabelText("E-mail"), "matheus@exemplo.com");
  await userEvent.type(screen.getByLabelText("Senha"), "nexo1234");
  await userEvent.click(screen.getByRole("button", { name: "Entrar" }));
}

async function submitCode(code: string) {
  await userEvent.type(await screen.findByLabelText("Código de verificação"), code);
  await userEvent.click(screen.getByRole("button", { name: "Confirmar" }));
}

describe("segundo fator no login", { timeout: 20_000 }, () => {
  it("login com segundo fator: depois da senha pede o código; código certo entra nas organizações", async () => {
    const calls = stubLogin();
    const router = renderApp("/login");
    await submitPassword();

    expect(await screen.findByLabelText("Código de verificação")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Abra o app autenticador do celular e digite o código de 6 dígitos do Nexo CRM.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Senha")).not.toBeInTheDocument();
    // sem sessão ainda: o login não recarrega quem está logado
    expect(calls.filter((p) => p === "/api/me")).toHaveLength(1);

    await submitCode("123456");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Organizações" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/superadmin/organizacoes");
  });

  it("código errado mostra 'Código incorreto…' e continua no passo do código", async () => {
    stubLogin();
    renderApp("/login");
    await submitPassword();
    await submitCode("000000");
    expect(
      await screen.findByText("Código incorreto. Confira o app e tente de novo."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Código de verificação")).toBeInTheDocument();
  });

  it("prazo do código esgotado (401 INVALID_TWO_FACTOR_COOKIE) volta ao passo da senha com a mensagem", async () => {
    stubLogin({
      "/api/auth/two-factor/verify-totp": () =>
        json({ code: "INVALID_TWO_FACTOR_COOKIE", message: "Invalid two factor cookie" }, 401),
    });
    renderApp("/login");
    await submitPassword();
    await submitCode("123456");
    const notice = await screen.findByText("O tempo para digitar o código acabou. Entre de novo.");
    // a mensagem só fica visível com o contêiner em .is-error (transitions.css esconde .t-error-msg)
    expect(notice.closest(".t-input-wrap")).toHaveClass("is-error");
    expect(screen.getByLabelText("Senha")).toBeInTheDocument();
    expect(screen.queryByLabelText("Código de verificação")).not.toBeInTheDocument();
  });

  it("excesso de tentativas (429) avisa para esperar e continua no passo do código", async () => {
    stubLogin({
      "/api/auth/two-factor/verify-totp": () => json({ message: "Too many requests" }, 429),
    });
    renderApp("/login");
    await submitPassword();
    await submitCode("123456");
    expect(
      await screen.findByText("Muitas tentativas. Espere um minuto e tente de novo."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Código de verificação")).toBeInTheDocument();
  });

  it("código reserva usa /two-factor/verify-backup-code", async () => {
    const calls = stubLogin();
    const router = renderApp("/login");
    await submitPassword();
    await userEvent.click(await screen.findByRole("button", { name: "Usar um código reserva" }));
    await userEvent.type(screen.getByLabelText("Código reserva"), "ABCDE-12340");
    await userEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Organizações" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/superadmin/organizacoes");
    expect(calls).toContain("/api/auth/two-factor/verify-backup-code");
    expect(calls).not.toContain("/api/auth/two-factor/verify-totp");
  });
});

describe("ativar o app autenticador", { timeout: 20_000 }, () => {
  it("superadmin sem segundo fator é levado de /superadmin/organizacoes para /ativar-verificacao", async () => {
    stubApi({ "/api/me": () => json(superadminMe(false)) });
    const router = renderApp("/superadmin/organizacoes");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Ative a verificação em duas etapas" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/ativar-verificacao");
  });

  it("cadastro: senha → QR, chave e 10 códigos; Ativar só habilita com a caixa marcada; código certo leva às organizações", async () => {
    let me = superadminMe(false);
    const calls = stubApi({
      "/api/me": () => json(me),
      "/api/auth/two-factor/enable": (body) =>
        body.password === "nexo1234"
          ? json({ method: "totp", totpURI: TOTP_URI, backupCodes: BACKUP_CODES })
          : json({ code: "INVALID_PASSWORD", message: "Invalid password" }, 400),
      "/api/auth/two-factor/verify-totp": (body) => {
        if (body.code !== "123456") return json({ code: "INVALID_CODE" }, 401);
        me = superadminMe(true);
        return json({ token: "t", user: {} });
      },
      "/api/superadmin/organizations": () => json([]),
    });
    const router = renderApp("/ativar-verificacao");

    expect(await screen.findByText("Confirme sua senha")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Senha"), "nexo1234");
    await userEvent.click(screen.getByRole("button", { name: "Continuar" }));

    const qr = await screen.findByRole("img", { name: "QR para o app autenticador" });
    expect(qr.getAttribute("src")).toMatch(/^data:image\/svg\+xml/);
    expect(
      screen.getByText("Não consegue ler o QR? Digite esta chave no app:"),
    ).toBeInTheDocument();
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP")).toBeInTheDocument();
    const codes = screen.getByRole("list", { name: "Códigos reserva" });
    expect(within(codes).getAllByRole("listitem")).toHaveLength(10);
    expect(screen.getByRole("button", { name: "Copiar códigos" })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Código de verificação"), "123456");
    const activate = screen.getByRole("button", { name: "Ativar" });
    expect(activate).toBeDisabled();
    await userEvent.click(screen.getByLabelText("Guardei os códigos reserva em lugar seguro"));
    expect(activate).toBeEnabled();
    await userEvent.click(activate);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Organizações" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/superadmin/organizacoes");
    expect(calls).toContain("/api/auth/two-factor/verify-totp");
  });

  it("secretFromTotpUri agrupa a chave de 4 em 4", () => {
    expect(secretFromTotpUri(TOTP_URI)).toBe("JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP");
    expect(secretFromTotpUri("não é uma URI")).toBe("");
  });
});

describe("superadmin com o segundo fator desligado no servidor", { timeout: 20_000 }, () => {
  it("a API responde two_factor_required com o `me` antigo em cache: recarrega o `me` e vai para /ativar-verificacao", async () => {
    let meCalls = 0;
    stubApi({
      "/api/me": () => json(superadminMe(++meCalls === 1)),
      "/api/superadmin/organizations": () => json({ error: "two_factor_required" }, 403),
    });
    const router = renderApp("/superadmin/organizacoes");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Ative a verificação em duas etapas" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/ativar-verificacao");
    expect(meCalls).toBeGreaterThan(1);
  });

  it("app autenticador já cadastrado (TOTP_ALREADY_ENABLED) não aparece como senha incorreta", async () => {
    stubApi({
      "/api/me": () => json(superadminMe(false)),
      "/api/auth/two-factor/enable": () =>
        json({ code: "TOTP_ALREADY_ENABLED", message: "TOTP is already enabled" }, 400),
    });
    renderApp("/ativar-verificacao");
    await userEvent.type(await screen.findByLabelText("Senha"), "nexo1234");
    await userEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(
      await screen.findByText(/Esta conta já tem um app autenticador cadastrado/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Senha incorreta. Tente de novo.")).not.toBeInTheDocument();
  });

  it("senha errada (INVALID_PASSWORD) continua dizendo senha incorreta", async () => {
    stubApi({
      "/api/me": () => json(superadminMe(false)),
      "/api/auth/two-factor/enable": () =>
        json({ code: "INVALID_PASSWORD", message: "Invalid password" }, 400),
    });
    renderApp("/ativar-verificacao");
    await userEvent.type(await screen.findByLabelText("Senha"), "errada99");
    await userEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByText("Senha incorreta. Tente de novo.")).toBeInTheDocument();
  });
});

describe("superadmin fora de uma organização", { timeout: 20_000 }, () => {
  it("não consulta os contadores da Caixa", async () => {
    const calls = stubApi({
      "/api/me": () => json(superadminMe(true)),
      "/api/superadmin/organizations": () => json([]),
    });
    renderApp("/superadmin/organizacoes");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Organizações" }),
    ).toBeInTheDocument();
    expect(calls).not.toContain("/api/org/conversations/counts");
  });

  it("abrir Agenda explica que é preciso entrar em uma organização, em vez de voltar calado", async () => {
    stubApi({ "/api/me": () => json(superadminMe(true)) });
    const router = renderApp("/agenda");
    expect(
      await screen.findByText("Entre em uma organização para ver esta página"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver organizações" })).toHaveAttribute(
      "href",
      "/superadmin/organizacoes",
    );
    expect(router.state.location.pathname).toBe("/agenda");
  });

  it("a página inicial continua levando às organizações", async () => {
    stubApi({
      "/api/me": () => json(superadminMe(true)),
      "/api/superadmin/organizations": () => json([]),
    });
    const router = renderApp("/");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Organizações" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/superadmin/organizacoes");
  });
});
