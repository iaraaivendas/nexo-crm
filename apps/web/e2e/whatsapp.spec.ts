import { expect, test } from "@playwright/test";
import { login } from "./helpers.ts";

test("admin: o WhatsApp reúne conversas, agentes e conexões", async ({ page }) => {
  await login(page);
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: /^WhatsApp/ })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Conversas" })).toBeVisible();

  const submenu = page.getByRole("navigation", { name: "WhatsApp" });
  await submenu.getByRole("link", { name: "Agentes de IA" }).click();
  await expect(page).toHaveURL(/\/whatsapp\/agentes$/);
  await expect(page.getByRole("heading", { level: 1, name: "Agentes de IA" })).toBeVisible();

  await submenu.getByRole("link", { name: "Conexões" }).click();
  await expect(page).toHaveURL(/\/whatsapp\/conexoes$/);
  const numeros = page.getByRole("list", { name: "Números de WhatsApp" });
  await expect(numeros.getByText("Orkesio", { exact: true })).toBeVisible();

  await submenu.getByRole("link", { name: "Conversas" }).click();
  await expect(page).toHaveURL(/\/caixa$/);
  await expect(page.locator(".conv").first()).toBeVisible();
});

test("o submenu cabe em 360 px e some dentro da conversa", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page);
  const submenu = page.getByRole("navigation", { name: "WhatsApp" });
  for (const path of ["/caixa", "/whatsapp/agentes", "/whatsapp/conexoes", "/whatsapp/importar"]) {
    await page.goto(path);
    await expect(submenu).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
  await page.goto("/caixa");
  await page.locator(".conv").first().click();
  await expect(page.getByRole("log", { name: "Mensagens" })).toBeVisible();
  await expect(submenu).toBeHidden();
});
