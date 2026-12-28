import { expect, type Page, test } from "@playwright/test";
import { login } from "./helpers.ts";

test.describe.configure({ timeout: 60_000 });

async function openAgenda(page: Page) {
  await login(page);
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Agenda" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Agenda" })).toBeVisible();
}

const semSobra = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("Agenda: criar fora do horário pede confirmação e o agendamento aparece", async ({ page }) => {
  // "hoje" fixo numa segunda antes da semana de 3 jan 2027: a tela precisa pular de semana
  // ao criar, seja qual for a data real em que o teste roda
  await page.clock.setFixedTime(new Date("2026-12-21T12:00:00-03:00"));
  await openAgenda(page);
  await expect(page.getByRole("tab", { name: "Semana" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Novo agendamento" }).click();
  const dialog = page.getByRole("dialog", { name: "Novo agendamento" });
  await expect(dialog).toBeVisible();

  await dialog.getByRole("searchbox", { name: "Contato" }).fill("Sérgio");
  // a lista acompanha a busca com atraso: escolhe pelo nome, não pela posição
  await dialog
    .getByRole("list", { name: "Contatos encontrados" })
    .getByRole("button", { name: /Sérgio Antunes/ })
    .click();
  await expect(dialog.getByText("Sérgio Antunes")).toBeVisible();
  // 3 jan 2027 é domingo: as duas unidades estão fechadas
  await dialog.getByLabel("Data").fill("2027-01-03");
  await dialog.getByLabel("Hora").fill("10:00");
  await dialog.getByLabel("Quem atende").selectOption({ label: "Bruna Teixeira" });
  await dialog.getByLabel("Unidade").selectOption({ label: "Centro" });
  await dialog.getByLabel("Procedimento ou assunto").fill("Avaliação facial");
  await dialog.getByRole("button", { name: "Criar agendamento" }).click();

  await expect(dialog.getByText("Fora do horário de Centro.")).toBeVisible();
  await expect(dialog.getByText("A unidade não abre nesse dia.")).toBeVisible();
  await dialog.getByRole("button", { name: "Agendar mesmo assim" }).click();

  await expect(page.getByText(/Agendamento criado: dom, 3 jan às 10:00/)).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/date=2027-01-03/);
  await expect(
    page.getByRole("button", {
      name: /^Sérgio Antunes, Avaliação facial, 10:00 às 11:00, Confirmado/,
    }),
  ).toBeVisible();
});

test("Agenda: o pedido da Ana no card abre o formulário preenchido", async ({ page }) => {
  await login(page);
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Funil" })
    .click();
  // o card mostra o pedido; o link para a Agenda fica no card aberto
  const card = page.locator("[data-deal-id]", { hasText: "Pedido da Ana" }).first();
  await expect(card).toBeVisible();
  await card.click();
  const link = page.getByRole("dialog").getByRole("link", { name: "Criar agendamento" });
  await expect(link).toBeVisible();
  await link.click();

  await expect(page).toHaveURL(/\/agenda/);
  const dialog = page.getByRole("dialog", { name: "Novo agendamento" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Pedido da Ana:")).toBeVisible();
  // o pedido sai da URL: recarregar não reabre o formulário
  await expect(page).not.toHaveURL(/novo=/);
  await expect(dialog.getByRole("radio", { name: "Pré-reserva" })).toBeChecked();
  await expect(dialog.getByLabel("Unidade")).not.toHaveValue("");
  await expect(dialog.getByLabel("Procedimento ou assunto")).not.toHaveValue("");
  await dialog.getByLabel("Quem atende").selectOption({ label: "Dra. Helena Prado" });
  await dialog.getByRole("button", { name: "Criar agendamento" }).click();

  // "manhã" na Zona Sul cai antes da abertura (10h): aí a tela pede confirmação
  const outcome = page.getByText(/Agendamento criado|Fora do horário/).first();
  await expect(outcome).toBeVisible();
  if ((await outcome.textContent())?.startsWith("Fora")) {
    await dialog.getByRole("button", { name: "Agendar mesmo assim" }).click();
  }
  await expect(page.getByText(/Agendamento criado/)).toBeVisible();
});

test("Agenda: mudar o estado na lista e ver o bloco do Google só leitura", async ({ page }) => {
  await openAgenda(page);
  const google = page.locator(".agrid .ev-google").first();
  await expect(google).toBeVisible();
  await expect(google).toHaveAttribute("title", /só leitura/);
  expect(await google.evaluate((el) => el.tagName)).toBe("DIV");

  await page.getByRole("tab", { name: "Lista" }).click();
  await expect(page).toHaveURL(/view=lista/);
  const row = page.locator(".alist-row", { hasText: "Confirmado" }).first();
  await expect(row).toBeVisible();
  const id = await row.getAttribute("data-appointment");
  await row.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/Google Calendar|Google:/).first()).toBeVisible();
  await dialog.getByText("Realizado", { exact: true }).click();
  await dialog.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.getByText("Agendamento salvo.")).toBeVisible();
  await expect(page.locator(`.alist-row[data-appointment="${id}"]`)).toContainText("Realizado");
});

test("Agenda a 360 px: começa no dia e não rola para o lado", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openAgenda(page);
  await expect(page.getByRole("tab", { name: "Dia" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("navigation", { name: "Dias da semana" })).toBeVisible();
  expect(await semSobra(page)).toBeLessThanOrEqual(0);
  await page.getByRole("tab", { name: "Mês" }).click();
  await expect(page.locator(".amonth-cell").first()).toBeVisible();
  expect(await semSobra(page)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Novo agendamento" }).click();
  const dialog = page.getByRole("dialog", { name: "Novo agendamento" });
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box?.width ?? 999).toBeLessThanOrEqual(360);
  expect(await semSobra(page)).toBeLessThanOrEqual(0);
});
