import { randomBytes } from "node:crypto";
import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

/**
 * Cria (ou promove) o superadmin. A senha inicial é aleatória e descartada:
 * o superadmin recebe um link de "Redefinir senha" para criar a dele.
 */
export async function seedSuperadmin(app: FastifyInstance, email: string) {
  const normalized = email.toLowerCase();
  const [existing] = await app.db
    .select({ id: schema.user.id, role: schema.user.role })
    .from(schema.user)
    .where(eq(schema.user.email, normalized))
    .limit(1);
  if (existing?.role === "superadmin") return { created: false, role: "superadmin" as const };
  // Conta comum com este e-mail (cadastrada antes do seed): não promove, porque a senha
  // dela é de quem a criou. Use outro e-mail ou trate essa conta antes.
  if (existing) {
    throw new Error(
      `Já existe uma conta ${normalized} que não é superadmin. Use outro e-mail para o superadmin.`,
    );
  }

  let created = false;
  if (!existing) {
    await app.auth.api.signUpEmail({
      body: {
        email: normalized,
        name: "Superadmin",
        password: randomBytes(24).toString("base64url"),
      },
    });
    created = true;
  }
  await app.db
    .update(schema.user)
    .set({ role: "superadmin" })
    .where(eq(schema.user.email, normalized));
  if (created) {
    await app.auth.api.requestPasswordReset({
      body: { email: normalized, redirectTo: "/recuperar-senha" },
    });
  }
  return { created, role: "superadmin" as const };
}

if (process.argv[1]?.endsWith("seed-superadmin.ts")) {
  const { createDb } = await import("@nexo/db");
  const { loadConfig } = await import("../src/config.ts");
  const { buildApp } = await import("../src/app.ts");
  const config = loadConfig();
  if (!config.superadminEmail) throw new Error("SUPERADMIN_EMAIL não definida");
  const db = createDb(config.databaseUrl);
  const app = await buildApp({ db, config }, { logger: true });
  const result = await seedSuperadmin(app, config.superadminEmail);
  app.log.info(result, "superadmin pronto");
  await app.close();
  await db.$client.end();
}
