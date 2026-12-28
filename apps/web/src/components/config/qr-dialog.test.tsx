import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Connection } from "../../features/connections/types.ts";
import { QrDialog } from "./qr-dialog.tsx";

const CONN: Connection = {
  id: "c1",
  instanceName: "principal",
  provider: "uazapi",
  phone: "+5551999990000",
  profileName: "Clínica",
  status: "disconnected",
  lastEventAt: null,
  readOnly: false,
};

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

let qrCalls = 0;

function stubApi(connectDelayMs = 0) {
  qrCalls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), "http://x").pathname;
      if (path.endsWith("/connect")) {
        if (connectDelayMs) await new Promise((r) => setTimeout(r, connectDelayMs));
        return json({ status: "connecting", qrBase64: "data:image/png;base64,AAAA" });
      }
      qrCalls += 1;
      return json({ status: "connecting", qrBase64: `data:image/png;base64,QR${qrCalls}` });
    }),
  );
}

function renderDialog() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const view = render(<QrDialog connection={CONN} onClose={() => {}} />, { wrapper });
  return {
    close: () => view.rerender(<QrDialog connection={null} onClose={() => {}} />),
  };
}

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("QrDialog", { timeout: 20_000 }, () => {
  it("renova o QR a cada 5 s com a janela aberta e para quando ela fecha", async () => {
    stubApi();
    const dialog = renderDialog();
    await advance(100);
    expect(qrCalls).toBe(1);
    await advance(5_000);
    expect(qrCalls).toBe(2);

    dialog.close();
    await advance(30_000);
    expect(qrCalls).toBe(2);
  });

  it("fechar antes do QR chegar não começa a renovar", async () => {
    stubApi(1_000);
    const dialog = renderDialog();
    await advance(100);
    dialog.close();
    await advance(30_000);
    expect(qrCalls).toBe(0);
  });
});
