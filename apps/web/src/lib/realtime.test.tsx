import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { playPing } from "./notify.ts";
import { useRealtime, useRealtimeInvalidation } from "./realtime.ts";

vi.mock("./notify.ts", () => ({ playPing: vi.fn(), setTitleCount: vi.fn() }));

class FakeSocket {
  static all: FakeSocket[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeSocket.all.push(this);
  }
  close() {
    this.closed = true;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  FakeSocket.all = [];
  Reflect.deleteProperty(document, "visibilityState");
});

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
}

/** Socket que caiu e reabriu depois do intervalo da reconexão. */
function dropAndReopen() {
  const old = FakeSocket.all.at(-1);
  old?.onclose?.();
  vi.advanceTimersByTime(30_000);
  FakeSocket.all.at(-1)?.onopen?.();
}

describe("useRealtime", () => {
  it("abre um socket novo quando a organização muda e fecha o antigo", () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    const { rerender, unmount } = renderHook(({ org }) => useRealtime(() => {}, org), {
      initialProps: { org: "org-a" as string | null },
    });
    expect(FakeSocket.all).toHaveLength(1);
    rerender({ org: "org-a" });
    expect(FakeSocket.all).toHaveLength(1);
    rerender({ org: "org-b" });
    expect(FakeSocket.all).toHaveLength(2);
    expect(FakeSocket.all[0]?.closed).toBe(true);
    expect(FakeSocket.all[1]?.closed).toBe(false);
    unmount();
    expect(FakeSocket.all[1]?.closed).toBe(true);
  });

  it("sem organização não abre socket", () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    renderHook(() => useRealtime(() => {}, null));
    expect(FakeSocket.all).toHaveLength(0);
  });

  it("ao reconectar pede a ressincronização; a primeira conexão não", () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeSocket);
    const onResync = vi.fn();
    renderHook(() => useRealtime(() => {}, "org-a", onResync));
    FakeSocket.all[0]?.onopen?.();
    expect(onResync).not.toHaveBeenCalled();
    dropAndReopen();
    expect(FakeSocket.all).toHaveLength(2);
    expect(onResync).toHaveBeenCalledTimes(1);
  });

  it("ao voltar para a aba ressincroniza; escondida, não", () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    const onResync = vi.fn();
    renderHook(() => useRealtime(() => {}, "org-a", onResync));
    FakeSocket.all[0]?.onopen?.();
    setVisibility("hidden");
    expect(onResync).not.toHaveBeenCalled();
    setVisibility("visible");
    expect(onResync).toHaveBeenCalledTimes(1);
  });

  it("ao voltar para a aba com o socket caído, reconecta na hora em vez de esperar", () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeSocket);
    const onResync = vi.fn();
    renderHook(() => useRealtime(() => {}, "org-a", onResync));
    FakeSocket.all[0]?.onopen?.();
    FakeSocket.all[0]?.onclose?.();
    setVisibility("visible");
    expect(FakeSocket.all).toHaveLength(2);
    FakeSocket.all[1]?.onopen?.();
    expect(onResync).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("depois de desmontar, voltar para a aba não faz nada", () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    const onResync = vi.fn();
    const { unmount } = renderHook(() => useRealtime(() => {}, "org-a", onResync));
    unmount();
    setVisibility("visible");
    expect(onResync).not.toHaveBeenCalled();
  });
});

describe("useRealtimeInvalidation", () => {
  it("ao reconectar, recarrega caixa, conversa, mensagens, funil e conexões", () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeSocket);
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => useRealtimeInvalidation("org-a"), { wrapper });
    FakeSocket.all[0]?.onopen?.();
    expect(invalidate).not.toHaveBeenCalled();
    dropAndReopen();
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        ["conversations"],
        ["conversation-counts"],
        ["messages"],
        ["conversation"],
        ["deals"],
        ["connections"],
      ]),
    );
  });

  it("toca o som quando chega mensagem do contato ou começa um handoff; a enviada pela equipe não", () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.mocked(playPing).mockClear();
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => useRealtimeInvalidation("org-a"), { wrapper });
    const socket = FakeSocket.all[0];
    socket?.onopen?.();
    const emit = (e: object) => socket?.onmessage?.({ data: JSON.stringify(e) });

    emit({ type: "message.created", conversationId: "c1", messageId: "m1", direction: "out" });
    expect(playPing).not.toHaveBeenCalled();
    emit({ type: "message.created", conversationId: "c1", messageId: "m2", direction: "in" });
    expect(playPing).toHaveBeenCalledTimes(1);
    emit({ type: "handoff.started", contactId: "k1", conversationId: "c1" });
    expect(playPing).toHaveBeenCalledTimes(2);

    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toEqual(
      expect.arrayContaining([["conversation", "c1"], ["contact", "k1"], ["deals"]]),
    );
  });

  it("card movido recarrega o funil, mas não no meio de uma gravação de card desta tela", () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => useRealtimeInvalidation("org-a"), { wrapper });
    const moved = { type: "deal.moved", dealId: "d1", pipelineId: "p1", stageId: "s1" };
    const emit = () => FakeSocket.all[0]?.onmessage?.({ data: JSON.stringify(moved) });
    const reloads = () =>
      invalidate.mock.calls.filter(([filters]) => filters?.queryKey?.[0] === "deals").length;

    emit();
    expect(reloads()).toBe(1);
    void qc
      .getMutationCache()
      .build(qc, { mutationKey: ["deal-update"], mutationFn: () => new Promise(() => {}) })
      .execute(undefined);
    emit();
    expect(reloads()).toBe(1);
  });
});
