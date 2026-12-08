import { expect, test } from "@playwright/test";
import { ADMIN } from "./helpers.ts";

const NAV = ["Painel", "Caixa", "Funil", "Contatos", "Agenda", "Relatórios", "Configurações"];

test("sem sessão vai para o login e, ao entrar, mostra o Painel e a navegação", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { level: 1, name: "Entrar" })).toBeVisible();

  await page.getByLabel("E-mail").fill(ADMIN.email);
  await page.getByLabel("Senha").fill(ADMIN.password);
  await page.getByRole("button", { name: "Entrar" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Painel" })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Principal" }).first();
  for (const label of NAV) {
    await expect(nav.getByRole("link", { name: label, exact: false }).first()).toBeVisible();
  }
});

test("senha errada mostra o erro", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(ADMIN.email);
  await page.getByLabel("Senha").fill("errada");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("E-mail ou senha incorretos.")).toBeVisible();
});

test("link de nova senha vencido volta ao pedido de link com aviso", async ({ page }) => {
  await page.goto("/recuperar-senha?error=INVALID_TOKEN");
  await expect(page.getByRole("heading", { level: 1, name: "Recuperar senha" })).toBeVisible();
  await expect(
    page.getByText("Este link venceu ou já foi usado. Peça um novo abaixo."),
  ).toBeVisible();
  await expect(page.getByLabel("E-mail")).toBeVisible();
});
