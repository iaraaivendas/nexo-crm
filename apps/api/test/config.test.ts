import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.ts";

describe("loadConfig: e-mail em produção", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "postgres://nexo:x@localhost:5432/nexo");
    vi.stubEnv("BETTER_AUTH_URL", "https://crm.exemplo.com");
    vi.stubEnv("BETTER_AUTH_SECRET", "segredo-de-teste-com-mais-de-32-caracteres!!");
    vi.stubEnv("APP_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
    vi.stubEnv("MAIL_FROM", "Teste <teste@exemplo.com>");
    vi.stubEnv("SUPERADMIN_EMAIL", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("produção sem RESEND_API_KEY (ausente ou vazia) não sobe", () => {
    vi.stubEnv("RESEND_API_KEY", "");
    expect(() => loadConfig()).toThrow(/RESEND_API_KEY/);
  });

  it("produção com RESEND_API_KEY sobe; MAIL_FROM vazio usa o padrão; SUPERADMIN_EMAIL vazio vira null", () => {
    vi.stubEnv("RESEND_API_KEY", "re_teste");
    vi.stubEnv("MAIL_FROM", "");
    const c = loadConfig();
    expect(c.resendApiKey).toBe("re_teste");
    expect(c.mailFrom).toBe("Nexo CRM <nao-responda@iaraautomacoes.com.br>");
    expect(c.superadminEmail).toBeNull();
  });

  it("desenvolvimento sem RESEND_API_KEY continua subindo (e-mail no log)", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("RESEND_API_KEY", "");
    expect(loadConfig().resendApiKey).toBeNull();
  });
});
