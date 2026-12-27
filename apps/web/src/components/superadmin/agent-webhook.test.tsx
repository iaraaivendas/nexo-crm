import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Agent } from "../../features/agents/types.ts";
import { json, renderInRouter, stubApi } from "../../test/render.tsx";
import { Toaster } from "../ui/toast.tsx";
import { AgentWebhookPanel } from "./agent-webhook.tsx";

afterEach(() => vi.unstubAllGlobals());

const BASE = "/api/superadmin/organizations/org1/agents/ag1";
const SECRET = "nexo_wh_SegredoDeTesteSegredoDeTesteSegredoDeTes";

const agent = (webhook: Partial<Agent["webhook"]> = {}) =>
  ({
    id: "ag1",
    name: "Ana",
    active: true,
    webhook: { url: null, secretSet: false, ready: false, ...webhook },
  }) as Agent;

function stub(testResult: unknown = { ok: true }) {
  return stubApi(({ method, path }) => {
    if (method === "PATCH" && path === BASE) return json(agent());
    if (path === `${BASE}/webhook-secret`) return json({ secret: SECRET }, 201);
    if (path === `${BASE}/webhook-test`) return json(testResult);
    return json([]);
  });
}

const render = (a: Agent) =>
  renderInRouter(
    <>
      <AgentWebhookPanel orgId="org1" agent={a} />
      <Toaster />
    </>,
  );

describe("webhook do n8n no Superadmin", { timeout: 20_000 }, () => {
  it("salva o endereço https e recusa http sem chamar a API", async () => {
    const calls = stub();
    render(agent());
    expect(await screen.findByText("Sem ligação com o n8n")).toBeInTheDocument();
    const input = screen.getByLabelText("Endereço do webhook do n8n");

    await userEvent.type(input, "http://n8n.exemplo.com/webhook/x");
    await userEvent.click(screen.getByRole("button", { name: "Salvar endereço" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Use um endereço https, sem usuário e senha",
    );
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);

    await userEvent.clear(input);
    await userEvent.type(input, "https://n8n.exemplo.com/webhook/nexo-assumir");
    await userEvent.click(screen.getByRole("button", { name: "Salvar endereço" }));
    expect(calls.filter((c) => c.method === "PATCH")).toEqual([
      {
        method: "PATCH",
        path: BASE,
        body: { webhookUrl: "https://n8n.exemplo.com/webhook/nexo-assumir" },
      },
    ]);
  });

  it("gera o segredo, mostra uma vez com o valor para o n8n e some ao fechar", async () => {
    const calls = stub();
    render(agent({ url: "https://n8n.exemplo.com/webhook/nexo-assumir" }));
    expect(await screen.findByText("Falta gerar o segredo")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Gerar segredo" }));
    const dialog = await screen.findByRole("dialog", { name: "Segredo do webhook de Ana" });
    expect(within(dialog).getByText(`Bearer ${SECRET}`)).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    await userEvent.click(within(dialog).getByRole("button", { name: "Pronto, já colei" }));
    expect(screen.queryByText(`Bearer ${SECRET}`)).not.toBeInTheDocument();
  });

  it("trocar o segredo pede confirmação, porque o n8n para de aceitar o atual", async () => {
    const calls = stub();
    render(agent({ url: "https://n8n.exemplo.com/w", secretSet: true, ready: true }));
    await userEvent.click(await screen.findByRole("button", { name: "Gerar outro segredo" }));
    const confirm = await screen.findByRole("dialog", { name: "Gerar outro segredo?" });
    expect(calls.filter((c) => c.method === "POST")).toEqual([]);
    await userEvent.click(within(confirm).getByRole("button", { name: "Gerar e trocar" }));
    expect(await screen.findByText(`Bearer ${SECRET}`)).toBeInTheDocument();
  });

  it("testar ligação: desligado sem segredo; ligado, mostra o resultado", async () => {
    stub();
    const { unmount } = render(agent({ url: "https://n8n.exemplo.com/w" }));
    expect(await screen.findByRole("button", { name: "Testar ligação" })).toBeDisabled();
    unmount();

    render(agent({ url: "https://n8n.exemplo.com/w", secretSet: true, ready: true }));
    expect(await screen.findByText("Ligado ao n8n")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Testar ligação" }));
    expect(await screen.findByText("O n8n respondeu: ligação funcionando.")).toBeInTheDocument();
  });

  it("n8n fora no teste: mostra o motivo como erro", async () => {
    stub({ ok: false, error: "O n8n respondeu 503." });
    render(agent({ url: "https://n8n.exemplo.com/w", secretSet: true, ready: true }));
    await userEvent.click(await screen.findByRole("button", { name: "Testar ligação" }));
    expect(await screen.findByText("O n8n respondeu 503.")).toBeInTheDocument();
  });
});
