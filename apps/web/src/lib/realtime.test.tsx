import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRealtime } from "./realtime.ts";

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
  FakeSocket.all = [];
});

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
});
