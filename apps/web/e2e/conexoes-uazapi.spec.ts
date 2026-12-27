import { expect, type Page, test } from "@playwright/test";
import { ADMIN, login, SUPERADMIN } from "./helpers.ts";

test.describe.configure({ timeout: 60_000 });

/** Entra como superadmin, abre a Clínica Aurora e o diálogo "Vincular número". */
async function abrirVincular(page: Page) {
  await login(page, SUPERADMIN, "Organizações");
  await page.getByRole("link", { name: "Clínica Aurora", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Clínica Aurora" })).toBeVisible();
  await page.getByRole("button", { name: "Vincular número" }).click();
  const dialogo = page.getByRole("dialog", { name: "Vincular número" });
  await expect(dialogo).toBeVisible();
  return dialogo;
}

function linhaDaConexao(page: Page, nome: string) {
  return page
    .getByRole("list", { name: "Números de WhatsApp" })
    .getByRole("listitem")
    .filter({ hasText: nome });
}

async function abrirConexoes(page: Page) {
  await page.getByRole("banner").getByRole("link", { name: "Configurações" }).click();
  await page
    .getByRole("navigation", { name: "Seções de configuração" })
    .getByRole("link", { name: "Conexões" })
    .click();
}

test.afterEach(async ({ page }) => {
  await page.evaluate(() => localStorage.removeItem("nexoMockConnection")).catch(() => undefined);
});

test("superadmin cria uma conexão pela Orkesio", async ({ page }) => {
  const dialogo = await abrirVincular(page);

  const grupo = dialogo.getByRole("group", { name: "Como conectar" });
  await expect(grupo.getByRole("radio", { name: "Orkesio (recomendado)" })).toBeChecked();
  await expect(
    grupo.getByRole("radio", { name: "Evolution (servidor próprio)" }),
  ).not.toBeChecked();
  await expect(grupo.getByRole("radio", { name: "API oficial da Meta" })).toBeDisabled();
  await expect(grupo).toContainText("Em breve");
  await expect(dialogo).not.toContainText("R$");

  // sem o token: só o nome e "Criar conexão"
  await expect(dialogo.getByLabel("Token da instância")).toHaveCount(0);
  await expect(dialogo.getByRole("button", { name: "Já tenho a instância" })).toBeVisible();

  await dialogo.getByLabel("Nome da conexão").fill("aurora vendas");
  await dialogo.getByRole("button", { name: "Criar conexão" }).click();
  await expect(dialogo.getByRole("alert")).toContainText("Use de 2 a 64 letras");

  await dialogo.getByLabel("Nome da conexão").fill("aurora-vendas");
  await dialogo.getByRole("button", { name: "Criar conexão" }).click();
  await expect(dialogo).toBeHidden();

  const nova = linhaDaConexao(page, "aurora-vendas");
  await expect(nova).toHaveCount(1);
  await expect(nova.getByText("Orkesio", { exact: true })).toBeVisible();
  await expect(nova).toContainText("Desconectado");
});

test("superadmin vincula instância da Orkesio existente e o token não aparece na página", async ({
  page,
}) => {
  const TOKEN = "tok-uazapi-segredo-12345";
  const dialogo = await abrirVincular(page);
  await dialogo.getByLabel("Nome da conexão").fill("aurora-suporte");
  await dialogo.getByRole("button", { name: "Já tenho a instância" }).click();

  const token = dialogo.getByLabel("Token da instância");
  await expect(token).toHaveAttribute("type", "password");
  await expect(token).toHaveAttribute("autocomplete", "off");
  await expect(dialogo.getByRole("button", { name: "Criar conexão" })).toHaveCount(0);

  // sem o token, nem chama a API
  await dialogo.getByRole("button", { name: "Vincular instância" }).click();
  await expect(dialogo.getByRole("alert")).toHaveText("Informe o token da instância.");

  // trocar de provedor limpa o token e volta ao "Criar conexão"
  await token.fill(TOKEN);
  await dialogo.getByRole("radio", { name: "Evolution (servidor próprio)" }).check();
  await expect(dialogo.getByLabel("Token da instância")).toHaveCount(0);
  await dialogo.getByRole("radio", { name: "Orkesio (recomendado)" }).check();
  await expect(dialogo.getByRole("button", { name: "Criar conexão" })).toBeVisible();
  await dialogo.getByRole("button", { name: "Já tenho a instância" }).click();
  await expect(dialogo.getByLabel("Token da instância")).toHaveValue("");

  await dialogo.getByLabel("Token da instância").fill(TOKEN);
  await dialogo.getByRole("button", { name: "Vincular instância" }).click();
  await expect(dialogo).toBeHidden();

  const nova = linhaDaConexao(page, "aurora-suporte");
  await expect(nova.getByText("Orkesio", { exact: true })).toBeVisible();

  // o token foi só para o servidor: nem na tela, nem no endereço, nem no armazenamento
  expect(await page.content()).not.toContain(TOKEN);
  expect(page.url()).not.toContain(TOKEN);
  const guardado = await page.evaluate(() =>
    JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]),
  );
  expect(guardado).not.toContain(TOKEN);

  // ao reabrir o diálogo, o campo não guarda o que foi digitado
  await page.getByRole("button", { name: "Vincular número" }).click();
  const reaberto = page.getByRole("dialog", { name: "Vincular número" });
  await expect(reaberto.getByLabel("Nome da conexão")).toHaveValue("");
  await reaberto.getByRole("button", { name: "Já tenho a instância" }).click();
  await expect(reaberto.getByLabel("Token da instância")).toHaveValue("");
});

test("superadmin: a Evolution segue como antes e o nome repetido avisa", async ({ page }) => {
  const dialogo = await abrirVincular(page);
  await dialogo.getByRole("radio", { name: "Evolution (servidor próprio)" }).check();
  await expect(dialogo.getByLabel("Token da instância")).toHaveCount(0);
  await expect(dialogo.getByRole("radio", { name: "Instância que já existe" })).toBeChecked();

  await dialogo.getByLabel("Nome da instância").fill("aurora-principal");
  await dialogo.getByRole("button", { name: "Vincular número" }).click();
  await expect(
    dialogo.getByText("Essa instância já está ligada a outra organização."),
  ).toBeVisible();

  await dialogo.getByLabel("Nome da instância").fill("aurora-evo");
  await dialogo.getByRole("button", { name: "Vincular número" }).click();
  await expect(dialogo).toBeHidden();
  const nova = linhaDaConexao(page, "aurora-evo");
  await expect(nova.getByText("Evolution", { exact: true })).toBeVisible();
});

test("admin vê o provedor e abre o QR", async ({ page }) => {
  await page.goto("/login");
  await page.evaluate(() => localStorage.setItem("nexoMockConnection", "disconnected"));
  await page.reload();
  await login(page, ADMIN);
  await abrirConexoes(page);

  const principal = linhaDaConexao(page, "aurora-principal");
  await expect(principal.getByText("Orkesio", { exact: true })).toBeVisible();
  await expect(
    linhaDaConexao(page, "aurora-zona-sul").getByText("Evolution", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("R$")).toHaveCount(0);

  await principal.getByRole("button", { name: "Conectar" }).click();
  const qr = page.getByRole("dialog", { name: "Conectar WhatsApp" });
  await expect(qr.getByRole("img", { name: "QR code para conectar o WhatsApp" })).toBeVisible();
  await qr.getByText("Fechar", { exact: true }).click();
  await expect(qr).toBeHidden();
  await expect(principal).toContainText("Conectando");
});

test("Configurações › WhatsApp no celular não estoura a largura", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, ADMIN);
  await page.goto("/configuracoes/conexoes");
  const lista = page.getByRole("list", { name: "Números de WhatsApp" });
  await expect(lista.getByRole("listitem")).toHaveCount(2);
  await expect(lista.getByText("Orkesio", { exact: true })).toBeVisible();
  await expect(lista.getByText("Evolution", { exact: true })).toBeVisible();

  const estouro = await page.evaluate(() => ({
    pagina: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    linhas: [...document.querySelectorAll(".connrow")].map((el) => el.scrollWidth - el.clientWidth),
  }));
  expect(estouro.pagina).toBeLessThanOrEqual(0);
  for (const sobra of estouro.linhas) expect(sobra).toBeLessThanOrEqual(0);
});
