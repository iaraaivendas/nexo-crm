import { expect, type Page, test } from "@playwright/test";
import { login } from "./helpers.ts";

test.describe.configure({ timeout: 60_000 });

async function openContatos(page: Page) {
  await login(page);
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Contatos" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Contatos" })).toBeVisible();
  await expect(page.locator(".crow[href]").first()).toBeVisible();
}

const semSobra = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("Contatos: busca vai para a URL e a ficha mostra a linha do tempo", async ({ page }) => {
  await openContatos(page);
  // a linha é uma grade de colunas no computador (outra tela já sobrescreveu .crow sem querer)
  await expect(page.locator(".crow[href]").first()).toHaveCSS("display", "grid");
  await page.getByRole("searchbox", { name: /Buscar por nome/ }).fill("Bianca");
  await expect(page).toHaveURL(/q=Bianca/);
  const linhas = page.locator(".crow[href]");
  await expect(linhas.first()).toContainText("Bianca");
  for (const t of await linhas.allTextContents()) expect(t).toContain("Bianca");

  await linhas.first().click();
  await expect(page).toHaveURL(/\/contatos\/[^/?]+$/);
  await expect(page.getByRole("heading", { level: 1, name: /Bianca/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Linha do tempo" })).toContainText(
    "Conversa no WhatsApp",
  );
  await page.getByRole("tab", { name: "Etapas" }).click();
  await expect(page.getByRole("region", { name: "Linha do tempo" })).not.toContainText(
    "Conversa no WhatsApp",
  );
});

test("Contatos: cadastrar abre a ficha e dá para iniciar a conversa", async ({ page }) => {
  await openContatos(page);
  await page.getByRole("button", { name: "Novo contato" }).click();
  await expect(page).toHaveURL(/novo=/);
  const dialogo = page.getByRole("dialog", { name: "Novo contato" });
  await dialogo.getByLabel("Nome").fill("Teste Automático");
  await dialogo.getByLabel("Telefone").fill("51 98888-7777");
  await dialogo.getByRole("button", { name: "Salvar contato" }).click();
  await expect(page).toHaveURL(/\/contatos\/[^/?]+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Teste Automático" })).toBeVisible();
  await page.getByRole("button", { name: "Iniciar conversa" }).first().click();
  await expect(page).toHaveURL(/\/caixa\/[^/?]+/);
});

test("Contatos: telefone repetido aponta para a ficha existente", async ({ page }) => {
  await openContatos(page);
  await page.getByRole("button", { name: "Novo contato" }).click();
  const dialogo = page.getByRole("dialog", { name: "Novo contato" });
  await dialogo.getByLabel("Nome").fill("Outra Mariana");
  await dialogo.getByLabel("Telefone").fill("51 90000-0001");
  await dialogo.getByRole("button", { name: "Salvar contato" }).click();
  await expect(dialogo.getByText("Esse telefone já está cadastrado.")).toBeVisible();
  await dialogo.getByRole("link", { name: "Abrir a ficha desse contato" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Mariana Souza" })).toBeVisible();
});

test("Contatos a 360 px: lista e ficha sem rolagem lateral", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openContatos(page);
  expect(await semSobra(page)).toBeLessThanOrEqual(0);
  await page.locator(".crow[href]").first().click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await semSobra(page)).toBeLessThanOrEqual(0);
});
