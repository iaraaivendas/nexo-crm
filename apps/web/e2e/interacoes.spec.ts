import { expect, type Page, test } from "@playwright/test";

/** Abre o app já logado (sessão do mock), sem passar pelo formulário. */
async function open(page: Page, path: string) {
  await page.goto("/login");
  await page.evaluate(() => localStorage.setItem("nexoMockSession", "u_rafael"));
  await page.goto(path);
  await page.locator(".app-content").first().waitFor();
}

test("Contato a 1024 px: o card do funil não invade a linha do tempo", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await open(page, "/contatos");
  await page.locator("[data-first-item]").first().click();
  const extra = page.getByRole("complementary", { name: "Card, agenda e conversa" });
  const tl = page.getByRole("region", { name: "Linha do tempo" });
  await expect(extra).toBeVisible();
  // o fim real do conteúdo (os cartões podem transbordar a caixa da coluna)
  const fimDosCartoes = await extra.evaluate((el) =>
    Math.max(...Array.from(el.children).map((c) => c.getBoundingClientRect().bottom)),
  );
  const b = await tl.boundingBox();
  // mesma coluna: a linha do tempo começa depois que o último cartão termina
  expect((b?.y ?? 0) + 1).toBeGreaterThanOrEqual(fimDosCartoes);
});

test("Caixa no computador: os filtros escondidos têm seta e o mouse alcança Aguardando", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page, "/caixa");
  const strip = page.locator(".caixa-tabs");
  const aguardando = page.getByRole("tab", { name: /Aguardando/ });
  const mais = page.getByRole("button", { name: "Ver mais filtros" });
  await expect(mais).toBeVisible();
  await mais.click();
  await expect
    .poll(async () => {
      const s = await strip.boundingBox();
      const t = await aguardando.boundingBox();
      return s && t ? t.x + t.width <= s.x + s.width + 1 : false;
    })
    .toBe(true);
  await aguardando.click();
  await expect(aguardando).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Ver filtros anteriores" })).toBeVisible();
});

test("Caixa no computador: a roda do mouse rola os filtros", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page, "/caixa");
  const strip = page.locator(".caixa-tabs");
  await strip.hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});

test("Conversa no celular: abas Conversa e Ficha; a ficha edita o contato", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/caixa");
  await page.locator(".conv").first().click();
  const abas = page.getByRole("tablist", { name: "Conversa e ficha" });
  const conversa = abas.getByRole("tab", { name: "Conversa" });
  const ficha = abas.getByRole("tab", { name: "Ficha" });
  await expect(conversa).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("textbox", { name: /^Mensagem/ })).toBeVisible();

  await ficha.click();
  await expect(ficha).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("textbox", { name: /^Mensagem/ })).toBeHidden();
  const nome = page.getByRole("tabpanel", { name: "Ficha" }).getByRole("textbox", { name: "Nome" });
  await nome.fill("Contato Editado no Celular");
  await nome.press("Enter");
  await expect(
    page.getByRole("heading", { level: 2, name: "Contato Editado no Celular" }),
  ).toBeVisible();
  const sobra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sobra).toBeLessThanOrEqual(0);

  await conversa.click();
  await expect(page.getByRole("textbox", { name: /^Mensagem/ })).toBeVisible();
});
