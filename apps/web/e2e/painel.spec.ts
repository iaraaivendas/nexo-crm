import { expect, test } from "@playwright/test";
import { login } from "./helpers.ts";

test("Painel: abre em /, o período vai para a URL e os cartões abrem a lista filtrada", async ({
  page,
}) => {
  await login(page);
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Painel" })).toBeVisible();

  const novos = page.getByRole("link", { name: /^Novos contatos/ }).locator(".v");
  await expect(novos).toHaveAttribute("aria-label", /\d/);
  const antes = await novos.getAttribute("aria-label");

  await page.getByRole("tab", { name: "7 dias" }).click();
  await expect(page).toHaveURL(/[?&]from=\d{4}-\d{2}-\d{2}/);
  await expect(page.getByRole("tab", { name: "7 dias" })).toHaveAttribute("aria-selected", "true");
  await expect(novos).not.toHaveAttribute("aria-label", antes ?? "");

  // a lista segue a regra da Caixa: aberta, sem a Ana, mais de 15 min sem resposta da equipe
  await expect(
    page.getByText("Contatos sem resposta da equipe há mais de 15 min", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/passou o bastão e ninguém respondeu/)).toHaveCount(0);

  await page.getByRole("link", { name: /^Aguardando humano/ }).click();
  await expect(page).toHaveURL(/\/caixa\?filter=aguardando/);
  await expect(page.getByRole("heading", { level: 1, name: "Conversas" })).toBeVisible();
});

test("Painel a 360 px: cartões em duas colunas e gráficos empilhados", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page);
  const tiles = page.locator(".kpis > a");
  await expect(tiles).toHaveCount(8);
  await expect(tiles.nth(2)).toBeVisible();
  await expect(page.locator(".t-skel")).toHaveCount(0);
  const a = await tiles.nth(0).boundingBox();
  const b = await tiles.nth(1).boundingBox();
  const c = await tiles.nth(2).boundingBox();
  expect(a && b && c).toBeTruthy();
  if (!a || !b || !c) return;
  expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  expect(c.y).toBeGreaterThan(a.y + a.height - 1);

  const widgets = page.locator(".widgets > article");
  const w1 = await widgets.nth(0).boundingBox();
  const w2 = await widgets.nth(1).boundingBox();
  expect(w1 && w2 && w2.y >= w1.y + w1.height).toBeTruthy();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
