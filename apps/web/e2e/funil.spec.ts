import { expect, type Page, test } from "@playwright/test";
import { login } from "./helpers.ts";

async function openFunil(page: Page) {
  await login(page);
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Funil" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Funil" })).toBeVisible();
  await expect(page.locator(".kcard").first()).toBeVisible();
}

// o primeiro carregamento do Vite em modo dev é lento; o arraste também renderiza a coluna inteira
test.describe.configure({ timeout: 60_000 });

const etapa = (page: Page, nome: string) => page.getByRole("region", { name: `Etapa ${nome}` });

test("Funil: arrastar um card de Novo para Informado grava a etapa", async ({ page }) => {
  await openFunil(page);
  await expect(page).toHaveURL(/\/funil/);

  const novo = etapa(page, "Novo");
  const informado = etapa(page, "Informado");
  const card = novo.locator(".kcard").first();
  const href = await card.locator("a.kcard-link").getAttribute("href");
  expect(href).toBeTruthy();
  const noDestino = informado.locator(`a.kcard-link[href="${href}"]`);
  await expect(noDestino).toHaveCount(0);

  const de = await card.boundingBox();
  const para = await informado.boundingBox();
  if (!de || !para) throw new Error("colunas sem tamanho");
  await page.mouse.move(de.x + de.width / 2, de.y + 30);
  await page.mouse.down();
  await page.mouse.move(de.x + de.width / 2 + 12, de.y + 40, { steps: 4 });
  await page.mouse.move(para.x + para.width / 2, para.y + 140, { steps: 16 });
  await page.mouse.up();

  await expect(noDestino).toHaveCount(1);
  await expect(novo.locator(`a.kcard-link[href="${href}"]`)).toHaveCount(0);

  // sai e volta: a tela busca de novo e o card continua em Informado
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Painel" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Painel" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Funil" })
    .click();
  await expect(etapa(page, "Informado").locator(`a.kcard-link[href="${href}"]`)).toHaveCount(1);
});

test("Funil: soma por coluna e filtro de etapa na URL", async ({ page }) => {
  await openFunil(page);
  await expect(etapa(page, "Qualificado").locator(".kcol-sum")).toContainText("R$");
  await page.getByRole("button", { name: /^Etapa/ }).click();
  await page.getByRole("menuitemradio", { name: "Qualificado" }).click();
  await expect(page).toHaveURL(/stageId=/);
  await expect(page.locator(".kcol-stage")).toHaveCount(1);
  await expect(etapa(page, "Qualificado")).toBeVisible();
  await page.getByRole("button", { name: "Tirar filtro de etapa" }).click();
  await expect(page.locator(".kcol-stage").nth(3)).toBeVisible();
});

test("Funil a 360 px: colunas roláveis e mover pelo menu", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openFunil(page);
  const sobra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sobra).toBeLessThanOrEqual(0);

  const card = etapa(page, "Novo").locator(".kcard").first();
  const href = await card.locator("a.kcard-link").getAttribute("href");
  await card.getByRole("button", { name: /^Mover card de/ }).click();
  await page.getByRole("menuitemradio", { name: "Qualificado" }).click();
  await expect(page.getByText(/foi para Qualificado/)).toBeVisible();
  await expect(etapa(page, "Qualificado").locator(`a.kcard-link[href="${href}"]`)).toHaveCount(1);
});
