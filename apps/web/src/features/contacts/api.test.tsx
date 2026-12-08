import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONTACT_PAGE, useContactPages } from "./api.ts";

afterEach(() => vi.unstubAllGlobals());

describe("useContactPages", () => {
  it("pede a próxima página por offset, sem passar do limite da API", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), "http://x");
        urls.push(`${url.pathname}${url.search}`);
        const offset = Number(url.searchParams.get("offset") ?? 0);
        const items = Array.from({ length: CONTACT_PAGE }, (_, i) => ({ id: String(offset + i) }));
        return new Response(JSON.stringify({ items, total: 500 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useContactPages({ tag: "botox" }), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(CONTACT_PAGE));
    for (let page = 1; page <= 4; page++) {
      await act(() => result.current.fetchNextPage());
    }
    await waitFor(() => expect(result.current.items).toHaveLength(5 * CONTACT_PAGE));
    expect(result.current.total).toBe(500);
    expect(urls).toEqual(
      [0, 1, 2, 3, 4].map(
        (p) => `/api/org/contacts?tag=botox&limit=${CONTACT_PAGE}&offset=${p * CONTACT_PAGE}`,
      ),
    );
  });
});
