import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConversationDetail } from "../../features/conversations/types.ts";
import { json, renderInRouter, stubApi } from "../../test/render.tsx";
import { PausedBanner, TakeOverButton } from "./ai-takeover.tsx";

afterEach(() => vi.unstubAllGlobals());

const ME = {
  user: { id: "u1", name: "Rafael Lima", email: "r@x.com", role: "user", twoFactorEnabled: false },
  organization: null,
  membership: { role: "usuario" },
};

const conversation = (over: Partial<ConversationDetail>) =>
  ({
    id: "cv1",
    contact: { id: "c1", name: "Joana", phone: "+5551999990000", avatarUrl: null },
    assignedTo: null,
    aiHandling: true,
    aiPaused: false,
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
