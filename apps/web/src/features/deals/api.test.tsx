import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useContact } from "../contacts/api.ts";
import { useCreateDeal, useUpdateDeal } from "./api.ts";

afterEach(() => vi.unstubAllGlobals());

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("useCreateDeal", () => {
  it("só termina depois que a ficha e a conversa já trazem o card novo", async () => {
    let created = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = new URL(String(input), "http://x").pathname;
        if (path === "/api/org/deals" && init?.method === "POST") {
          created = true;
          return json({ id: "d1" }, 201);
        }
        if (path === "/api/org/contacts/c1")
          return json({ id: "c1", deal: created ? { id: "d1" } : null });
        if (path === "/api/org/conversations/v1")
          return json({ id: "v1", deal: created ? { id: "d1" } : null });
        return json(null, 404);
      }),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () => ({
        contact: useContact("c1"),
        conversation: useQuery({
          queryKey: ["conversation", "v1"],
          queryFn: async () =>
            (await fetch("/api/org/conversations/v1")).json() as Promise<{
              deal: { id: string } | null;
            }>,
        }),
        create: useCreateDeal(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.contact.data?.deal).toBeNull());
    await waitFor(() => expect(result.current.conversation.data?.deal).toBeNull());

    await act(() => result.current.create.mutateAsync({ pipelineId: "p1", contactId: "c1" }));

    // o botão "Criar card" fica travado (isPending) até aqui: sem janela para um segundo clique
    type WithDeal = { deal: { id: string } | null };
    expect(qc.getQueryData<WithDeal>(["contact", "c1"])?.deal?.id).toBe("d1");
    expect(qc.getQueryData<WithDeal>(["conversation", "v1"])?.deal?.id).toBe("d1");
  });
});

describe("useUpdateDeal", () => {
  const setup = () => {
    const sent: { path: string; body: unknown; finish: () => void }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((resolve) => {
            sent.push({
              path: new URL(String(input), "http://x").pathname,
              body: JSON.parse(String(init?.body)),
              finish: () => resolve(json({ id: "d1" })),
            });
          }),
      ),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    return { sent, ...renderHook(() => useUpdateDeal(), { wrapper }) };
  };

  it("duas mudanças seguidas saem na ordem: a segunda espera a primeira terminar", async () => {
    const { sent, result } = setup();
    act(() => {
      result.current.mutate({ id: "d1", assignedTo: "u1" });
      result.current.mutate({ id: "d1", assignedTo: "u2" });
    });
    await waitFor(() => expect(sent).toHaveLength(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(sent.map((r) => r.body)).toEqual([{ assignedTo: "u1" }]);

    await act(async () => sent[0]?.finish());
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]?.body).toEqual({ assignedTo: "u2" });
    await act(async () => sent[1]?.finish());
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });
});
