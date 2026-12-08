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
