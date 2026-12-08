import { expect, type Page } from "@playwright/test";

export const ADMIN = { email: "admin@exemplo.com", password: "nexo1234" };
export const SUPERADMIN = { email: "matheus@exemplo.com", password: "nexo1234" };
/** Código do app autenticador aceito pelo mock. */
export const TOTP_CODE = "123456";

/**
 * Entra pelo formulário (modo mock) e espera o título. Quem tem o app autenticador ligado
 * (o superadmin) passa pelo passo do código.
 */
export async function login(page: Page, user = ADMIN, expectTitle = "Painel") {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(user.email);
  await page.getByLabel("Senha").fill(user.password);
  await page.getByRole("button", { name: "Entrar" }).click();
  const heading = page.getByRole("heading", { level: 1, name: expectTitle });
  const code = page.getByLabel("Código de verificação");
  await expect(heading.or(code)).toBeVisible();
  if (await code.isVisible()) {
    await code.fill(TOTP_CODE);
    await page.getByRole("button", { name: "Confirmar" }).click();
  }
  await expect(heading).toBeVisible();
}
