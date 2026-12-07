import { expect, type Page, test } from "@playwright/test";
import { login } from "./helpers.ts";

/** Gancho do modo mock (src/mocks/realtime.ts): simula uma mensagem do contato. */
type MockWindow = Window & { __nexoMock?: { receive: (id?: string, text?: string) => unknown } };

const AI_LOCK =
  "Ana está atendendo esta conversa. Você poderá responder quando ela passar o bastão para a equipe.";

async function openCaixa(page: Page) {
  await login(page);
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: /^Caixa/ })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Caixa" })).toBeVisible();
  await expect(page.locator(".conv").first()).toBeVisible();
}

test("Caixa: mensagem nova aparece com contador, abrir zera e enviar passa de enviando a enviada", async ({
  page,
}) => {
  await openCaixa(page);
  await expect(page).toHaveURL(/\/caixa$/);

  // conversa já com a equipe (sem a Ana), para o compositor ficar livre
  const alvo = page.locator(".conv", { hasText: "Passou para" }).first();
  const href = await alvo.getAttribute("href");
  const id = href?.split("/").pop()?.split("?")[0];
  expect(id).toBeTruthy();

  const texto = `Chegou agora pelo teste ${Date.now()}`;
  await page.evaluate(
    ([cid, t]) => (window as MockWindow).__nexoMock?.receive(cid, t),
    [id ?? "", texto],
  );

  const item = page.locator(`.conv[href="/caixa/${id}"]`);
  await expect(item).toContainText(texto);
  await expect(item.locator(".conv-count")).toBeVisible();

  await item.click();
  await expect(page).toHaveURL(new RegExp(`/caixa/${id}`));
  await expect(page.getByRole("log", { name: "Mensagens" })).toContainText(texto);
  await expect(item.locator(".conv-count")).toHaveCount(0);

  const resposta = `Resposta do teste ${Date.now()}`;
  const campo = page.getByRole("textbox", { name: /^Mensagem para/ });
  await campo.fill(resposta);
  await campo.press("Enter");
  const bolha = page.locator(".msg", { hasText: resposta });
  await expect(bolha.locator(".msg-status")).toHaveText("Enviando");
  await expect(bolha.locator(".msg-status")).toHaveText("Enviada");
  await expect(campo).toHaveValue("");
});

test("Caixa: com a Ana atendendo, o compositor fica bloqueado com o aviso", async ({ page }) => {
  await openCaixa(page);
  await page.locator(".conv", { hasText: "Ana está atendendo" }).first().click();
  await expect(page.getByText(AI_LOCK, { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /indisponível enquanto a Ana atende/ }),
  ).toBeDisabled();
});

test("Caixa a 360 px: lista e conversa como páginas lado a lado", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openCaixa(page);
  const lista = page.locator("section.caixa-list");
  const conversa = page.locator("section.caixa-detail");
  // a página fora de cena fica inerte e transparente (08-page-side-by-side)
  await expect(lista).not.toHaveAttribute("inert");
  await expect(conversa).toHaveAttribute("inert");

  await page.locator(".conv").first().click();
  await expect(page).toHaveURL(/\/caixa\/[^/?]+/);
  await expect(conversa).not.toHaveAttribute("inert");
  await expect(lista).toHaveAttribute("inert");
  await expect(lista).toHaveCSS("opacity", "0");
  await expect(page.getByRole("textbox", { name: /^Mensagem/ })).toBeVisible();
  const sobra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sobra).toBeLessThanOrEqual(0);

  await page.getByRole("link", { name: "Voltar para a lista" }).click();
  await expect(page).toHaveURL(/\/caixa$/);
  await expect(lista).not.toHaveAttribute("inert");
  await expect(lista).toHaveCSS("opacity", "1");
});
