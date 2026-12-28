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

describe("loadConfig: Uazapi e trava de número de teste", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DATABASE_URL", "postgres://nexo:x@localhost:5432/nexo");
    vi.stubEnv("UAZAPI_BASE_URL", "");
    vi.stubEnv("UAZAPI_ADMIN_TOKEN", "");
    vi.stubEnv("PUBLIC_WEBHOOK_BASE_URL", "");
    vi.stubEnv("WHATSAPP_TEST_ALLOWLIST", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("WHATSAPP_TEST_ALLOWLIST vira lista de dígitos", () => {
    vi.stubEnv("WHATSAPP_TEST_ALLOWLIST", "+55 (51) 90000-0001, 5511988887777 ,,");
    expect(loadConfig().whatsappTestAllowlist).toEqual(["5551900000001", "5511988887777"]);
  });

  it("WHATSAPP_TEST_ALLOWLIST vazia (ou só espaços) não restringe nada", () => {
    expect(loadConfig().whatsappTestAllowlist).toEqual([]);
    vi.stubEnv("WHATSAPP_TEST_ALLOWLIST", "   ");
    expect(loadConfig().whatsappTestAllowlist).toEqual([]);
  });

  it("WHATSAPP_TEST_ALLOWLIST preenchida sem nenhum número não sobe (não vira 'sem trava')", () => {
    vi.stubEnv("WHATSAPP_TEST_ALLOWLIST", "meu-numero-de-teste");
    expect(() => loadConfig()).toThrow(/WHATSAPP_TEST_ALLOWLIST/);
  });

  it("variáveis da Uazapi: ausentes ou vazias viram null; preenchidas passam como estão", () => {
    const empty = loadConfig();
    expect(empty.uazapi).toEqual({ baseUrl: null, adminToken: null });
    expect(empty.publicWebhookBaseUrl).toBeNull();

    vi.stubEnv("UAZAPI_BASE_URL", "https://exemplo.uazapi.com");
    vi.stubEnv("UAZAPI_ADMIN_TOKEN", "admin-token-de-teste");
    vi.stubEnv("PUBLIC_WEBHOOK_BASE_URL", "https://crm.exemplo.com");
    const filled = loadConfig();
    expect(filled.uazapi).toEqual({
      baseUrl: "https://exemplo.uazapi.com",
      adminToken: "admin-token-de-teste",
    });
    expect(filled.publicWebhookBaseUrl).toBe("https://crm.exemplo.com");
  });
});
