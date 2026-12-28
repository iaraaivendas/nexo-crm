/**
 * Teste do infra/caddy/Caddyfile (serviço `web` de produção). Mora no worker só porque infra/
 * não tem pacote nem Vitest. A sintaxe é conferida à parte com `caddy validate` (plano de
 * segurança, tarefa 2); aqui fica a regra: limite de corpo por caminho e bloqueio de moldura.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const caddyfile = readFileSync(new URL("../../../infra/caddy/Caddyfile", import.meta.url), "utf8");

/** Proxy para a API: `api:3000` por padrão; NEXO_API_UPSTREAM troca o nome atrás do Traefik do Swarm. */
const API_PROXY = "reverse_proxy {$NEXO_API_UPSTREAM:api:3000}";

/** Corpo do bloco `handle @<nome> { … }`, contando chaves aninhadas. */
function handleBlock(name: string): string {
  const start = caddyfile.indexOf(`handle @${name} {`);
  if (start < 0) return "";
  let depth = 0;
  for (let i = caddyfile.indexOf("{", start); i < caddyfile.length; i++) {
    if (caddyfile[i] === "{") depth++;
    if (caddyfile[i] === "}" && --depth === 0) return caddyfile.slice(start, i + 1);
  }
  return "";
}

describe("infra/caddy/Caddyfile", () => {
  it("bloqueia moldura de outro site e recursos que o Nexo não usa", () => {
    expect(caddyfile).toContain('X-Frame-Options "DENY"');
    expect(caddyfile).toContain(`Content-Security-Policy "frame-ancestors 'none'"`);
  });

  it("não sobrescreve a CSP que a API manda (a mídia isolada com sandbox continua valendo)", () => {
    // "-Server" deixa o bloco header adiado: sem o "?", a CSP do Caddy troca a da resposta da API.
    expect(caddyfile).toContain(`?Content-Security-Policy "frame-ancestors 'none'"`);
    expect(caddyfile).not.toMatch(/^s*Content-Security-Policy /m);
    expect(caddyfile).toContain(
      'Permissions-Policy "camera=(), geolocation=(), payment=(), usb=()"',
    );
  });

  it("webhook aceita até 70 MB (mídia em base64) e vai para a API", () => {
    const block = handleBlock("webhooks");
    expect(caddyfile).toMatch(/@webhooks path \/webhooks\/\*/);
    expect(block).toMatch(/request_body\s*\{\s*max_size 70MB\s*\}/);
    expect(block).toContain(API_PROXY);
  });

  it("API e tempo real aceitam até 20 MB (arquivo da caixa vai até 16 MB)", () => {
    const block = handleBlock("backend");
    expect(caddyfile).toMatch(/@backend path \/api\/\* \/ws\n/);
    expect(block).toMatch(/request_body\s*\{\s*max_size 20MB\s*\}/);
    expect(block).toContain(API_PROXY);
  });

  it("aceita o IP real do cliente só quando vem de rede privada (o proxy da frente)", () => {
    // Atrás do Traefik, sem isso todo cliente teria o IP do proxy e dividiria o mesmo limite de login.
    expect(caddyfile).toMatch(
      /servers\s*\{\s*(#[^\n]*\n\s*)*trusted_proxies static private_ranges\s*\}/,
    );
  });
});
