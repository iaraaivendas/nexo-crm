import { describe, expect, it } from "vitest";
import { downConnection, isConnectionDown } from "./status.ts";
import type { Connection } from "./types.ts";

const conn = (over: Partial<Connection>): Connection => ({
  id: "c1",
  instanceName: "principal",
  provider: "evolution",
  phone: "+5551999990000",
  profileName: null,
  status: "connected",
  lastEventAt: null,
  readOnly: false,
  ...over,
});

describe("isConnectionDown", () => {
  it("desconectado e conectando estão fora do ar; conectado e sem número, não", () => {
    expect(isConnectionDown("disconnected")).toBe(true);
    expect(isConnectionDown("connecting")).toBe(true);
    expect(isConnectionDown("connected")).toBe(false);
    expect(isConnectionDown(null)).toBe(false);
  });
});

describe("downConnection", () => {
  it("acha o número que já funcionou e está conectando (aguardando o QR)", () => {
    expect(downConnection([conn({ status: "connecting" })])?.status).toBe("connecting");
  });

  it("ignora número que nunca conectou e número só leitura", () => {
    expect(
      downConnection([
        conn({ id: "a", phone: null, status: "disconnected" }),
        conn({ id: "b", readOnly: true, status: "disconnected" }),
        conn({ id: "c" }),
      ]),
    ).toBeUndefined();
  });

  it("prefere o desconectado ao que está conectando", () => {
    expect(
      downConnection([
        conn({ id: "a", status: "connecting" }),
        conn({ id: "b", status: "disconnected" }),
      ])?.id,
    ).toBe("b");
  });
});
