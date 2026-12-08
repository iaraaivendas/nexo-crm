import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { installShutdown } from "../src/lib/shutdown.ts";

describe("desligamento", () => {
  it("SIGTERM fecha o app (requisições em curso, filas, banco) uma vez e sai com 0", async () => {
    const proc = new EventEmitter();
    const close = vi.fn(async () => {});
    const exit = vi.fn();
    installShutdown({ close, log: { info: vi.fn(), error: vi.fn() } }, { proc, exit });

    proc.emit("SIGTERM");
    proc.emit("SIGINT");
    await vi.waitFor(() => expect(exit).toHaveBeenCalled());
    expect(close).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("falha ao fechar sai com 1", async () => {
    const proc = new EventEmitter();
    const exit = vi.fn();
    const error = vi.fn();
    installShutdown(
      { close: async () => Promise.reject(new Error("x")), log: { info: vi.fn(), error } },
      { proc, exit },
    );
    proc.emit("SIGTERM");
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(error).toHaveBeenCalled();
  });
});
