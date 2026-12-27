import { expect, type Page, test } from "@playwright/test";

/** Usuário semeado por apps/api/test/e2e-server.ts (senha de teste da API). */
const ADMIN = { email: "admin@exemplo.com", password: "senha-de-teste-123" };
const CONTROL = "http://localhost:3001";
const NAV = ["Painel", "WhatsApp", "Funil", "Contatos", "Agenda", "Relatórios"];

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(ADMIN.email);
  await page.getByLabel("Senha").fill(ADMIN.password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Painel" })).toBeVisible();
}

async function go(page: Page, label: string, heading = label) {
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: label })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
}

async function seeded(): Promise<{ conversations: string[] }> {
  const res = await fetch(`${CONTROL}/state`);
  return (await res.json()) as { conversations: string[] };
}

// Configurações fica no topo, fora da navegação principal
const configuracoes = (page: Page) =>
  page.getByRole("link", { name: "Configurações", exact: true });
const fase = (page: Page, nome: string) => page.getByRole("region", { name: `Fase ${nome}` });

test("Task 5: sem sessão vai para o login; com a conta real entra no Painel com a navegação", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await login(page);
  const nav = page.getByRole("navigation", { name: "Principal" }).first();
  for (const label of NAV) {
    await expect(nav.getByRole("link", { name: label, exact: false }).first()).toBeVisible();
  }
  await expect(configuracoes(page)).toBeVisible();
});

test("Task 17: mensagem recebida aparece com contador pelo tempo real, abrir zera e enviar vai de Enviando a Enviada", async ({
  page,
}) => {
  const [id] = (await seeded()).conversations;
  await login(page);
  await go(page, "WhatsApp", "Conversas");
  const item = page.locator(`.conv[href="/caixa/${id}"]`);
  await expect(item).toContainText("Joana");

  const texto = `Chegou pelo webhook de teste ${Date.now()}`;
  const res = await fetch(`${CONTROL}/receive`, {
    method: "POST",
    body: JSON.stringify({ conversationId: id, text: texto }),
  });
  expect(res.status).toBe(204);
  await expect(item).toContainText(texto);
  await expect(item.locator(".conv-count")).toBeVisible();

  await item.click();
  await expect(page.getByRole("log", { name: "Mensagens" })).toContainText(texto);
  await expect(item.locator(".conv-count")).toHaveCount(0);

  const resposta = `Resposta pela API real ${Date.now()}`;
  const campo = page.getByRole("textbox", { name: /^Mensagem para/ });
  await campo.fill(resposta);
  await campo.press("Enter");
  const bolha = page.locator(".msg", { hasText: resposta });
  await expect(bolha.locator(".msg-status")).toHaveText("Enviando");
  await expect(bolha.locator(".msg-status")).toHaveText("Enviada");
});

test("Task 21: arrastar o card de Novo para Informado grava pela API e continua lá ao recarregar", async ({
  page,
}) => {
  await login(page);
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Funil" })
    .click();
  await expect(page).toHaveURL(/\/funil/);
  const card = fase(page, "Novo").locator("[data-deal-id]").first();
  await expect(card).toBeVisible();
  const id = await card.getAttribute("data-deal-id");
  expect(id).toBeTruthy();
  const cardEm = (nome: string) => fase(page, nome).locator(`[data-deal-id="${id}"]`);

  // o card muda de coluna antes da resposta: espera a API confirmar para então recarregar
  const gravado = page.waitForResponse(
    (r) => r.request().method() === "PATCH" && r.url().endsWith(`/api/org/deals/${id}`),
  );
  await card.dragTo(fase(page, "Informado"));
  expect((await gravado).status()).toBe(200);
  await expect(cardEm("Informado")).toHaveCount(1);

  await page.reload();
  await expect(cardEm("Informado")).toHaveCount(1);
  await expect(cardEm("Novo")).toHaveCount(0);
});

test("Task 20: no Essencial com 2 funis, Novo pipeline abre o aviso do plano e a lista fica com 2", async ({
  page,
}) => {
  await login(page);
  await configuracoes(page).click();
  await expect(page.getByRole("heading", { level: 1, name: "Configurações" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Seções de configuração" })
    .getByRole("link", { name: "Funis" })
    .click();
  const lista = page.getByRole("list", { name: "Pipelines ativos" });
  await expect(lista.getByRole("listitem")).toHaveCount(2);
  await page.getByRole("button", { name: "Novo pipeline" }).click();
  const aviso = page.getByRole("dialog", { name: "Disponível no plano Profissional" });
  await expect(aviso).toBeVisible();
  await aviso.getByRole("button", { name: "Entendi" }).click();
  await expect(lista.getByRole("listitem")).toHaveCount(2);
});

test("Task 31: o Painel lê a API, o período vai para a URL e Aguardando humano abre a caixa filtrada", async ({
  page,
}) => {
  await login(page);
  await expect(page).toHaveURL(/:5173\/$/);
  const novos = page.getByRole("link", { name: /^Novos contatos/ }).locator(".v");
  await expect(novos).toHaveAttribute("aria-label", /\d/);

  await page.getByRole("tab", { name: "7 dias" }).click();
  await expect(page).toHaveURL(/[?&]from=\d{4}-\d{2}-\d{2}/);
  await expect(page.getByRole("tab", { name: "7 dias" })).toHaveAttribute("aria-selected", "true");

  await page.getByRole("link", { name: /^Aguardando humano/ }).click();
  await expect(page).toHaveURL(/\/caixa\?filter=aguardando/);
  await expect(page.locator(".conv").first()).toBeVisible();
});
