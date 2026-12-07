export interface AppConfig {
  databaseUrl: string;
  /** URL pública onde o navegador acessa o app (o web faz proxy de /api). */
  baseUrl: string;
  authSecret: string;
  superadminEmail: string | null;
  resendApiKey: string | null;
  mailFrom: string;
  trustedOrigins: string[];
  isProduction: boolean;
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
    baseUrl,
    authSecret: required(
      "BETTER_AUTH_SECRET",
      isProduction ? undefined : "dev-secret-nao-use-em-producao-0123456789",
    ),
    superadminEmail: process.env.SUPERADMIN_EMAIL?.toLowerCase() ?? null,
    resendApiKey: process.env.RESEND_API_KEY ?? null,
    mailFrom: process.env.MAIL_FROM ?? "Nexo CRM <nao-responda@iaraautomacoes.com.br>",
    trustedOrigins: [baseUrl],
    isProduction,
  };
}
