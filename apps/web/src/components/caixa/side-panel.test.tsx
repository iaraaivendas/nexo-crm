import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ContactDetail } from "../../features/contacts/types.ts";
import type { ConversationDetail } from "../../features/conversations/types.ts";
import { json, renderInRouter, stubApi } from "../../test/render.tsx";
import { SidePanel } from "./side-panel.tsx";

afterEach(() => vi.unstubAllGlobals());

const CONTACT = {
  id: "c1",
  name: "Carla Menezes",
  phone: "+5551999990000",
  email: null,
  origin: null,
  tags: [],
  avatarUrl: null,
  createdAt: "2026-12-01T12:00:00.000Z",
  lastMessageAt: null,
  deal: null,
  notes: null,
  optIn: null,
  fields: {},
  ai: null,
  conversation: null,
  appointments: [],
} satisfies ContactDetail;

const CONVERSATION = {
  contact: { id: "c1", name: "Carla Menezes" },
  deal: null,
  handoff: null,
} as unknown as ConversationDetail;

describe("SidePanel", { timeout: 20_000 }, () => {
  it("apagar o nome do contato avisa no campo e não grava", async () => {
    const calls = stubApi(({ method, path }) => {
      if (method === "GET" && path === "/api/org/contacts/c1") return json(CONTACT);
      if (path === "/api/org/contacts/c1/timeline") return json([]);
      if (path === "/api/org/pipelines") return json([]);
      return json(CONTACT);
    });
    renderInRouter(<SidePanel conversation={CONVERSATION} />);
    const name = await screen.findByLabelText("Nome");
    expect(name).toHaveValue("Carla Menezes");
    await userEvent.clear(name);
    await userEvent.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent("Informe o nome.");
    expect(calls.filter((c) => c.method === "PATCH")).toEqual([]);

    await userEvent.type(name, "Carla M.{Enter}");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(calls.filter((c) => c.method === "PATCH")).toEqual([
      { method: "PATCH", path: "/api/org/contacts/c1", body: { name: "Carla M." } },
    ]);
  });
});
