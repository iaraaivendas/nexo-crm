import type { Db } from "@nexo/db";
import { getIP } from "better-auth/api";
import { describe, expect, it } from "vitest";
import { createAuth } from "../src/auth.ts";
import { testConfig } from "./helpers.ts";

// O limite de tentativas do login conta por IP. Em produção a requisição passa pelo Traefik e
// pelo Caddy, então o X-Forwarded-For chega com o cliente e os saltos da rede interna.
const auth = createAuth({ db: {} as Db, config: testConfig, sendMail: async () => {} });

function ipOf(forwardedFor: string) {
  return getIP(new Headers({ "x-forwarded-for": forwardedFor }), auth.options);
}

describe("IP do cliente para o limite de tentativas", () => {
  it("ignora os proxies da rede interna e acha o cliente", () => {
    expect(ipOf("203.0.113.9, 10.0.1.5")).toBe("203.0.113.9");
    expect(ipOf("203.0.113.9, 172.18.0.4, 10.0.1.5")).toBe("203.0.113.9");
  });

  it("não aceita um IP falso que o cliente põe à esquerda", () => {
    expect(ipOf("198.51.100.7, 203.0.113.9, 10.0.1.5")).toBe("203.0.113.9");
  });

  it("continua lendo o cabeçalho com um IP só", () => {
    expect(ipOf("203.0.113.9")).toBe("203.0.113.9");
  });
});
