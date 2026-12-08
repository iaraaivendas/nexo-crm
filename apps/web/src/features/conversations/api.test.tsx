import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useMarkReadWhenSeen } from "./api.ts";

let visibility: DocumentVisibilityState = "visible";
let focused = true;

function setup() {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  const reads: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") reads.push(new URL(String(input), "http://x").pathname);
      return new Response(null, { status: 204 });
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { reads, wrapper };
}

/** Dá tempo a um efeito que dispararia a chamada. */
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "visibilityState");
  visibility = "visible";
  focused = true;
});

describe("useMarkReadWhenSeen", () => {
  it("com a conversa aberta e a janela em foco, marca como lida", async () => {
    const { reads, wrapper } = setup();
    renderHook(() => useMarkReadWhenSeen("v1", 2), { wrapper });
    await waitFor(() => expect(reads).toEqual(["/api/org/conversations/v1/read"]));
  });

  it("janela sem foco não marca; marca quando a pessoa volta para ela", async () => {
    focused = false;
    const { reads, wrapper } = setup();
    renderHook(() => useMarkReadWhenSeen("v1", 2), { wrapper });
    await settle();
    expect(reads).toEqual([]);
    focused = true;
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(reads).toEqual(["/api/org/conversations/v1/read"]));
  });

  it("aba escondida não marca; marca quando a aba volta a ficar visível", async () => {
    visibility = "hidden";
    const { reads, wrapper } = setup();
    renderHook(() => useMarkReadWhenSeen("v1", 3), { wrapper });
    await settle();
    expect(reads).toEqual([]);
    visibility = "visible";
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(reads).toEqual(["/api/org/conversations/v1/read"]));
  });

  it("sem mensagens novas não chama a API", async () => {
    const { reads, wrapper } = setup();
    renderHook(() => useMarkReadWhenSeen("v1", 0), { wrapper });
    await settle();
    expect(reads).toEqual([]);
  });
});
