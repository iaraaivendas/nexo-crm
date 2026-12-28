import { expect, type Page, test } from "@playwright/test";
import { login } from "./helpers.ts";

test.describe.configure({ timeout: 60_000 });

async function openRelatorios(page: Page) {
  await login(page);
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Relatórios" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Relatórios" })).toBeVisible();
}

test("Relatórios: tabela do funil acompanha o período e abre a etapa no quadro", async ({
  page,
}) => {
  await openRelatorios(page);
  const tabela = page.getByRole("table", { name: /Funil por etapa/ });
  await expect(tabela).toBeVisible();
  for (const col of ["Entradas", "Conversão", "Saídas", "Agora", "Tempo médio"])
    await expect(tabela.getByRole("columnheader", { name: col })).toBeVisible();

  const qualificado = tabela.getByRole("row", { name: /Qualificado/ });
  const antes = await qualificado.textContent();
  await page.getByRole("tab", { name: "7 dias" }).click();
  await expect(page).toHaveURL(/\/relatorios\?.*from=\d{4}-\d{2}-\d{2}/);
  await expect(qualificado).not.toHaveText(antes ?? "");

  // os mesmos números do gráfico de mensagens, em tabela
  const toggle = page.getByRole("button", { name: "Ver como tabela" });
  await toggle.click();
  await expect(page.getByRole("table", { name: "Mensagens enviadas por semana" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Esconder tabela" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );

  await qualificado.getByRole("link", { name: "Qualificado" }).click();
  await expect(page).toHaveURL(/\/funil\?.*stageId=/);
  // o quadro mostra só a fase escolhida; a pílula tira o filtro e as outras voltam
  await expect(page.getByRole("region", { name: "Fase Qualificado" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Fase / })).toHaveCount(1);
  await page.getByRole("button", { name: "Tirar filtro de fase Qualificado" }).click();
  await expect(page).not.toHaveURL(/stageId=/);
  await expect(page.getByRole("region", { name: "Fase Novo" })).toBeVisible();
});

test("Relatórios a 360 px: a tabela rola dentro do cartão, a página não", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page);
  // no celular, Relatórios fica no menu "Mais" da barra de baixo
  await page.getByRole("button", { name: "Mais" }).click();
  await page.getByRole("menuitem", { name: "Relatórios" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Relatórios" })).toBeVisible();
  await expect(page.getByRole("table", { name: /Funil por etapa/ })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.locator(".kpis > a")).toHaveCount(8);
});
