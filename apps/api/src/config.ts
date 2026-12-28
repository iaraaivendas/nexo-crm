import { DEV_ENCRYPTION_KEY } from "@nexo/db";
import { type StorageConfig, storageConfigFromEnv } from "@nexo/storage";

export interface AppConfig {
  databaseUrl: string;
  redisUrl: string | null;
  /** URL pública onde o navegador acessa o app (o web faz proxy de /api). */
  baseUrl: string;
  authSecret: string;
  superadminEmail: string | null;
  resendApiKey: string | null;
  mailFrom: string;
  trustedOrigins: string[];
  isProduction: boolean;
  /** 32 bytes em base64 (AES-256-GCM). */
  encryptionKey: string;
  evolution: {
    baseUrl: string | null;
    globalApiKey: string | null;
    webhookSecret: string | null;
    /** URL pública do webhook para instâncias criadas pelo CRM (dev: túnel). */
    publicWebhookUrl: string | null;
  };
  /** Uazapi (API não oficial do WhatsApp). Sem UAZAPI_BASE_URL a API sobe sem cliente da Uazapi. */
  uazapi: { baseUrl: string | null; adminToken: string | null };
  /** URL pública da API, base do webhook que a Uazapi chama (dev: túnel). */
  publicWebhookBaseUrl: string | null;
  /**
   * Trava de envio em desenvolvimento: com a lista preenchida, só sai mensagem para esses números
   * (só dígitos). Lista vazia não restringe nada (produção).
   */
  whatsappTestAllowlist: string[];
  /** R2 com as variáveis R2_*; sem elas, disco local (STORAGE_LOCAL_DIR). */
  storage: StorageConfig;
  /** OAuth do Google Calendar; sem GOOGLE_CLIENT_ID/SECRET a agenda funciona sem Google. */
  google: { clientId: string; clientSecret: string; redirectUri: string } | null;
}

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Variável de ambiente ${name} não definida`);
  return value;
}

/**
 * "+55 (51) 90000-0001, 5511988887777" vira ["5551900000001", "5511988887777"]. Valor preenchido
 * sem nenhum número não vira lista vazia (que liberaria todos os envios): a API não sobe.
 */
function parseTestAllowlist(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  const numbers = raw
    .split(",")
    .map((item) => item.replace(/\D/g, ""))
    .filter(Boolean);
  if (numbers.length === 0) {
    throw new Error("WHATSAPP_TEST_ALLOWLIST preenchida, mas sem nenhum número válido");
  }
  return numbers;
}

export function loadConfig(): AppConfig {
  const isProduction = process.env.NODE_ENV === "production";
  const baseUrl = required("BETTER_AUTH_URL", isProduction ? undefined : "http://localhost:5173");
  return {
    databaseUrl: required("DATABASE_URL"),
    redisUrl: process.env.REDIS_URL || null,
    baseUrl,
    authSecret: required(
      "BETTER_AUTH_SECRET",
      isProduction ? undefined : "dev-secret-nao-use-em-producao-0123456789",
    ),
    superadminEmail: process.env.SUPERADMIN_EMAIL?.toLowerCase() || null,
    // Em produção o e-mail é obrigatório: sem ele, convite e senha nova iriam inteiros para o log.
    resendApiKey: isProduction ? required("RESEND_API_KEY") : process.env.RESEND_API_KEY || null,
    mailFrom: process.env.MAIL_FROM || "Nexo CRM <nao-responda@iaraautomacoes.com.br>",
    trustedOrigins: [baseUrl],
    isProduction,
    encryptionKey: required("APP_ENCRYPTION_KEY", isProduction ? undefined : DEV_ENCRYPTION_KEY),
    evolution: {
      baseUrl: process.env.EVOLUTION_BASE_URL || null,
      globalApiKey: process.env.EVOLUTION_GLOBAL_APIKEY || null,
      webhookSecret: process.env.EVOLUTION_WEBHOOK_SECRET || null,
      publicWebhookUrl: process.env.EVOLUTION_PUBLIC_WEBHOOK_URL || null,
    },
    uazapi: {
      baseUrl: process.env.UAZAPI_BASE_URL || null,
      adminToken: process.env.UAZAPI_ADMIN_TOKEN || null,
    },
    publicWebhookBaseUrl: process.env.PUBLIC_WEBHOOK_BASE_URL || null,
    whatsappTestAllowlist: parseTestAllowlist(process.env.WHATSAPP_TEST_ALLOWLIST),
    storage: storageConfigFromEnv(process.env),
    google:
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
        ? {
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
            redirectUri: process.env.GOOGLE_REDIRECT_URI || `${baseUrl}/api/org/google/callback`,
          }
        : null,
  };
}
