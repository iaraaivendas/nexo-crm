import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConversationDetail } from "../../features/conversations/types.ts";
import { json, renderInRouter, stubApi } from "../../test/render.tsx";
import { AgentLinkedBanner, HandbackNotice, PausedBanner, TakeOverButton } from "./ai-takeover.tsx";

afterEach(() => vi.unstubAllGlobals());

const ME = {
  user: { id: "u1", name: "Rafael Lima", email: "r@x.com", role: "user", twoFactorEnabled: false },
  organization: null,
  membership: { role: "usuario" },
};

const conversation = (over: Partial<ConversationDetail>) =>
  ({
    id: "cv1",
    contact: { id: "c1", name: "Joana", phone: "+5551900000003", avatarUrl: null },
    assignedTo: null,
    aiHandling: true,
    aiPaused: false,
    agentLinked: false,
    aiNotice: null,
    ...over,
  }) as ConversationDetail;

function stub() {
  return stubApi(({ path }) => {
    if (path === "/api/me") return json(ME);
    if (path === "/api/org/conversations/cv1/takeover")
      return json(conversation({ aiHandling: false, aiPaused: true }));
    if (path === "/api/org/conversations/cv1/handback")
      return json(conversation({ aiHandling: true, aiPaused: false }));
    return json([]);
  });
}

describe("Assumir conversa", { timeout: 20_000 }, () => {
  it("com a Ana atendendo, o botão assume a conversa", async () => {
    const calls = stub();
    renderInRouter(<TakeOverButton conversation={conversation({})} />);
    await userEvent.click(await screen.findByRole("button", { name: "Assumir conversa" }));
    expect(calls.filter((c) => c.method === "POST")).toEqual([
      { method: "POST", path: "/api/org/conversations/cv1/takeover", body: null },
    ]);
  });

  it("conversa assumida mostra quem assumiu e devolve para a Ana", async () => {
    const calls = stub();
    renderInRouter(
      <PausedBanner
        conversation={conversation({
          aiHandling: false,
          aiPaused: true,
          assignedTo: { id: "u1", name: "Rafael Lima" },
        })}
      />,
    );
    expect(await screen.findByText("Você assumiu a conversa.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Devolver para a Ana" }));
    expect(calls.filter((c) => c.method === "POST")).toEqual([
      { method: "POST", path: "/api/org/conversations/cv1/handback", body: null },
    ]);
  });

  it("assumida por outra pessoa: mostra o primeiro nome dela", async () => {
    stub();
    renderInRouter(
      <PausedBanner
        conversation={conversation({
          aiHandling: false,
          aiPaused: true,
          assignedTo: { id: "u2", name: "Bruna Alves" },
        })}
      />,
    );
    expect(await screen.findByText("Bruna assumiu a conversa.")).toBeInTheDocument();
  });
});

describe("aviso à Ana pelo n8n", { timeout: 20_000 }, () => {
  const paused = (aiNotice: ConversationDetail["aiNotice"]) =>
    conversation({
      aiHandling: false,
      aiPaused: true,
      agentLinked: true,
      assignedTo: { id: "u1", name: "Rafael Lima" },
      aiNotice,
    });
  const notice = (
    status: NonNullable<ConversationDetail["aiNotice"]>["status"],
    action: "assumida" | "devolvida" = "assumida",
    error: string | null = null,
  ) => ({ action, status, attempts: 1, error });

  it("agente ligado e a Ana sem conduzir pelo Nexo: oferece Assumir", async () => {
    const calls = stub();
    renderInRouter(
      <AgentLinkedBanner conversation={conversation({ aiHandling: false, agentLinked: true })} />,
    );
    expect(
      await screen.findByText("Se a Ana estiver respondendo este contato, assuma para ela parar."),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Assumir conversa" }));
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it.each([
    ["pendente", "Avisando a Ana…"],
    ["enviando", "Avisando a Ana…"],
    ["entregue", "Ana em silêncio."],
    ["sem_ligacao", "Agente sem ligação com o n8n: a Ana não foi avisada."],
    ["sem_telefone", "Contato sem telefone: a Ana não foi avisada."],
  ] as const)("assumida %s → %s", async (status, text) => {
    stub();
    renderInRouter(<PausedBanner conversation={paused(notice(status))} />);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("aviso que falhou: diz que não chegou, o motivo e que tenta de novo", async () => {
    stub();
    renderInRouter(
      <PausedBanner conversation={paused(notice("falhou", "assumida", "O n8n respondeu 503."))} />,
    );
    expect(
      await screen.findByText("O aviso não chegou à Ana. Tentando de novo."),
    ).toBeInTheDocument();
    expect(screen.getByText("O n8n respondeu 503.")).toBeInTheDocument();
    expect(screen.queryByText("Ana em silêncio.")).not.toBeInTheDocument();
  });

  it("sem aviso (nenhum agente ligado): não promete nada sobre a Ana", async () => {
    stub();
    renderInRouter(<PausedBanner conversation={paused(null)} />);
    expect(await screen.findByText("Você assumiu a conversa.")).toBeInTheDocument();
    expect(screen.queryByText(/Ana em silêncio|Avisando a Ana/)).not.toBeInTheDocument();
  });

  it.each([
    ["pendente", "Devolvendo para a Ana…"],
    ["falhou", "A devolução não chegou à Ana. Tentando de novo."],
    ["sem_ligacao", "Agente sem ligação com o n8n: a Ana não foi avisada da devolução."],
  ] as const)("devolvida %s → %s", async (status, text) => {
    stub();
    renderInRouter(
      <HandbackNotice
        conversation={conversation({ aiHandling: true, aiNotice: notice(status, "devolvida") })}
      />,
    );
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("devolução entregue: a faixa some", async () => {
    stub();
    const { container } = renderInRouter(
      <>
        <span>marcador</span>
        <HandbackNotice
          conversation={conversation({
            aiHandling: true,
            aiNotice: notice("entregue", "devolvida"),
          })}
        />
      </>,
    );
    await screen.findByText("marcador");
    expect(container.querySelector(".ai-banner")).toBeNull();
  });
});
