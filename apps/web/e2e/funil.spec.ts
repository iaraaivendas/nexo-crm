import { expect, type Page, test } from "@playwright/test";
import { login } from "./helpers.ts";

async function openFunil(page: Page) {
  await login(page);
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Funil" })
    .click();
  await expect(page).toHaveURL(/\/funil/);
  await expect(page.getByRole("heading", { level: 1, name: "Atendimento Ana" })).toBeVisible();
  await expect(fase(page, "Novo").locator("[data-deal-id]").first()).toBeVisible();
}

// o primeiro carregamento do Vite em modo dev é lento
test.describe.configure({ timeout: 60_000 });

const fase = (page: Page, nome: string) => page.getByRole("region", { name: `Fase ${nome}` });
const cardPorId = (page: Page, nome: string, id: string) =>
  fase(page, nome).locator(`[data-deal-id="${id}"]`);

async function primeiroCard(page: Page, nome: string) {
  const card = fase(page, nome).locator("[data-deal-id]").first();
  const id = await card.getAttribute("data-deal-id");
  if (!id) throw new Error("card sem id");
  return { card, id };
}

test("Funil: arrastar um card de Novo para Informado grava a fase", async ({ page }) => {
  await openFunil(page);
  const { card, id } = await primeiroCard(page, "Novo");
  await expect(cardPorId(page, "Informado", id)).toHaveCount(0);

  await card.dragTo(fase(page, "Informado"));

  await expect(cardPorId(page, "Informado", id)).toHaveCount(1);
  await expect(cardPorId(page, "Novo", id)).toHaveCount(0);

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
  await expect(cardPorId(page, "Informado", id)).toHaveCount(1);
});

test("Funil: card aberto move de fase e guarda o valor", async ({ page }) => {
  await openFunil(page);
  const { card, id } = await primeiroCard(page, "Novo");
  await card.click();
  await expect(page).toHaveURL(new RegExp(`card=${id}`));

  const modal = page.getByRole("dialog");
  await modal.getByPlaceholder("0,00").fill("500");
  await modal
    .getByRole("complementary", { name: "Mover card para fase" })
    .getByRole("button", { name: /Qualificado/ })
    .click();
  await expect(modal.getByRole("region", { name: "Fase atual" })).toContainText("Qualificado");
  await modal.getByRole("button", { name: "Fechar card" }).last().click();
  await expect(page).not.toHaveURL(/card=/);

  const movido = cardPorId(page, "Qualificado", id);
  await expect(movido).toHaveCount(1);
  await expect(movido).toContainText("R$ 500,00");
});

test("Funil: soma por fase, busca e filtro na URL", async ({ page }) => {
  await openFunil(page);
  await expect(fase(page, "Qualificado")).toContainText("R$");

  const busca = page.getByRole("searchbox", { name: "Procurar cards" });
  // os dados do modo demonstração variam com a hora: busca o nome do primeiro card visível
  const nome = (
    (await page.locator("[data-deal-id] span.font-semibold").first().textContent()) ?? ""
  ).trim();
  await busca.fill(nome);
  await expect(page).toHaveURL(new RegExp(`q=${encodeURIComponent(nome.split(" ")[0] ?? "")}`));
  const achados = page.locator("[data-deal-id]");
  await expect(achados.first()).toContainText(nome);
  for (const card of await achados.all()) await expect(card).toContainText(nome);
  await busca.fill("");
  await expect(page).not.toHaveURL(/q=/);

  await page.getByRole("button", { name: "Filtrar cards" }).click();
  await page
    .getByRole("combobox", { name: "Responsável" })
    .selectOption({ label: "Rafael Moreira" });
  await expect(page).toHaveURL(/assignedTo=/);
  await expect(page.locator("[data-deal-id]").first()).toContainText("Rafael Moreira");
});

test("Funil: criar novo card no formato Pipefy", async ({ page }) => {
  await openFunil(page);
  await page.getByRole("button", { name: "Criar novo card" }).click();
  const form = page.getByRole("dialog", { name: "Atendimento Ana" });
  await form.getByLabel(/Nome do contato/).fill("Paciente Teste");
  await form.getByLabel(/Telefone/).fill("51988887777");
  await expect(form.getByLabel(/Título do card/)).toHaveValue("Paciente Teste");
  await form.getByLabel("Valor (R$)").fill("350");
  await form.getByLabel("Procedimento").fill("Limpeza de pele");
  await form.getByRole("button", { name: "Criar novo card" }).click();

  await expect(page.getByText("Card de Paciente Teste criado em Novo.")).toBeVisible();
  const novo = fase(page, "Novo").getByRole("button", { name: /^Paciente Teste/ });
  await expect(novo).toContainText("R$ 350,00");
  await expect(novo).toContainText("Limpeza de pele");
});

test("Funil a 360 px: sem rolagem lateral da página e mover pelo card aberto", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openFunil(page);
  const sobra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sobra).toBeLessThanOrEqual(0);

  const { card, id } = await primeiroCard(page, "Novo");
  await card.click();
  await page.getByRole("button", { name: "Mover para fase" }).click();
  await page
    .getByRole("dialog", { name: "Mover card para fase" })
    .getByRole("button", { name: /Qualificado/ })
    .click();
  await page.getByRole("button", { name: "Voltar" }).click();
  await expect(cardPorId(page, "Qualificado", id)).toHaveCount(1);
});

test("Funil: card aberto edita título, nome e responsável no lugar, com Salvo e Desfazer", async ({
  page,
}) => {
  await openFunil(page);
  const { card, id } = await primeiroCard(page, "Novo");
  await card.click();
  const modal = page.getByRole("dialog");

  const titulo = modal.getByRole("textbox", { name: "Título do card" });
  await titulo.fill("Retorno do botox");
  await titulo.press("Enter");
  const aviso = page.getByRole("status").filter({ hasText: "Salvo" }).last();
  await expect(aviso).toBeVisible();
  await expect(aviso.getByRole("button", { name: "Desfazer" })).toBeVisible();
  await expect(modal).toHaveAccessibleName("Retorno do botox");

  const nome = modal.getByRole("textbox", { name: "Nome" });
  await nome.fill("Maria Teste Editada");
  await nome.blur();
  await expect(page.getByRole("status").filter({ hasText: "Salvo" })).not.toHaveCount(0);

  const resp = modal.getByRole("combobox", { name: "Responsável" });
  await resp.selectOption({ label: "Sem responsável" });
  await expect(cardPorId(page, "Novo", id)).toContainText("Sem responsável");
  await resp.selectOption({ label: "Rafael Moreira" });
  await expect(cardPorId(page, "Novo", id)).toContainText("Rafael Moreira");

  // fecha e abre de novo: tudo continua salvo
  await modal.getByRole("button", { name: "Fechar card" }).last().click();
  await cardPorId(page, "Novo", id).click();
  await expect(modal.getByRole("textbox", { name: "Título do card" })).toHaveValue(
    "Retorno do botox",
  );
  await expect(modal.getByRole("textbox", { name: "Nome" })).toHaveValue("Maria Teste Editada");
});

test("Funil: Desfazer volta o campo e apagar um campo também salva", async ({ page }) => {
  await openFunil(page);
  const { card, id } = await primeiroCard(page, "Novo");
  await card.click();
  const modal = page.getByRole("dialog");
  const proc = modal.getByRole("textbox", { name: "Procedimento" });

  await proc.fill("Preenchimento labial");
  await proc.blur();
  await page.getByRole("button", { name: "Desfazer" }).last().click();
  await expect(page.getByRole("status").filter({ hasText: "Alteração desfeita" })).toBeVisible();
  // o campo volta quando a lista recarrega, logo depois do aviso
  await expect(proc).not.toHaveValue("Preenchimento labial");

  await proc.fill("Bioestimulador");
  await proc.blur();
  await expect(page.getByRole("status").filter({ hasText: "Salvo" }).last()).toBeVisible();
  await proc.fill("");
  await proc.blur();
  await modal.getByRole("button", { name: "Fechar card" }).last().click();
  await cardPorId(page, "Novo", id).click();
  await expect(modal.getByRole("textbox", { name: "Procedimento" })).toHaveValue("");
});

test("Funil: telefone do card criado à mão é editável; o de quem conversa no WhatsApp fica travado", async ({
  page,
}) => {
  await openFunil(page);
  await page.getByRole("button", { name: "Criar novo card" }).click();
  const form = page.getByRole("dialog", { name: "Atendimento Ana" });
  await form.getByLabel(/Nome do contato/).fill("Paciente Fone");
  await form.getByLabel(/Telefone/).fill("51988880000");
  await form.getByRole("button", { name: "Criar novo card" }).click();
  await fase(page, "Novo")
    .getByRole("button", { name: /^Paciente Fone/ })
    .click();
  const modal = page.getByRole("dialog");
  const fone = modal.getByRole("textbox", { name: "Telefone" });
  await fone.fill("(51) 97777-1234");
  await fone.blur();
  await expect(page.getByRole("status").filter({ hasText: "Salvo" }).last()).toBeVisible();
  await expect(fone).toHaveValue("+55 51 97777-1234");
  await modal.getByRole("button", { name: "Fechar card" }).last().click();

  // card que veio do WhatsApp: o número é o da conversa
  const comConversa = fase(page, "Novo").locator("[data-deal-id][data-has-conversation]").first();
  await comConversa.click();
  await expect(modal.getByRole("textbox", { name: "Telefone" })).toHaveCount(0);
  await expect(modal.getByText("Número da conversa no WhatsApp")).toBeVisible();
});
