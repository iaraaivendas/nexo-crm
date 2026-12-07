import { expect, type Page } from "@playwright/test";

export const ADMIN = { email: "admin@exemplo.com", password: "nexo1234" };
export const SUPERADMIN = { email: "matheus@exemplo.com", password: "nexo1234" };

/** Entra pelo formulário (modo mock) e espera o Painel. */
export async function login(page: Page, user = ADMIN, expectTitle = "Painel") {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(user.email);
  await page.getByLabel("Senha").fill(user.password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { level: 1, name: expectTitle })).toBeVisible();
}
