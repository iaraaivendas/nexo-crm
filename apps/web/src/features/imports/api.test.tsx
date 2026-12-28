import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useHistoryImport, useUndoImport } from "./api.ts";

afterEach(() => vi.unstubAllGlobals());

/** Telas que mostram o que a importação grava ou o desfazer tira. */
const SCREENS = [
  ["contacts"],
  ["contact", "c1"],
  ["conversations"],
  ["conversation", "v1"],
  ["messages", "v1"],
  ["conversation-counts"],
  ["timeline", "c1"],
  ["deals"],
  ["imports"],
];

function setup(body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    ),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  for (const key of SCREENS) qc.setQueryData(key, {});
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

const stale = (qc: QueryClient) =>
  SCREENS.filter((key) => !qc.getQueryState(key)?.isInvalidated).map((key) => key.join("/"));

describe("depois de gravar ou desfazer, as telas abertas recarregam", () => {
  it("desfazer marca conversas, mensagens, contadores, cards e linha do tempo", async () => {
    const { qc, wrapper } = setup({ remove: {}, keep: {} });
    const { result } = renderHook(() => useUndoImport(), { wrapper });
    await act(() => result.current.mutateAsync("b1"));
    expect(stale(qc)).toEqual([]);
  });

  it("importar histórico também", async () => {
    const { qc, wrapper } = setup({ totals: {}, batchId: "b1" });
    const { result } = renderHook(() => useHistoryImport(), { wrapper });
    await act(() =>
      result.current.mutateAsync({
        format: "csv",
        content: "telefone,data,autor,texto",
        connectionId: "x",
        contactAuthors: ["lead"],
      }),
    );
    expect(stale(qc)).toEqual([]);
  });
});
