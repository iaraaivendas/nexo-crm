import { expect, type Page, test } from "@playwright/test";
import { login } from "./helpers.ts";

test.describe.configure({ timeout: 60_000 });

const csv = (text: string, name = "contatos.csv") => ({
  name,
  mimeType: "text/csv",
  buffer: Buffer.from(text, "utf8"),
});

async function openImport(page: Page) {
  await login(page);
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Contatos" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Contatos" })).toBeVisible();
  await page.getByRole("link", { name: "Importar contatos" }).click();
  await expect(page).toHaveURL(/\/whatsapp\/importar$/);
  await expect(page.getByRole("heading", { level: 1, name: "Importação" })).toBeVisible();
}

test("admin importa contatos de uma planilha e eles aparecem em Contatos", async ({ page }) => {
  await openImport(page);
  await page
    .locator('input[type="file"]')
    .setInputFiles(
      csv(
        "Nome;Celular;Etiquetas\n" +
          "Teresa Importada;(51) 99000-0077;vip, retorno\n" +
          "Sem Número;;\n",
      ),
    );
  await expect(page.getByLabel("Telefone")).toHaveValue("Celular");
  await expect(page.getByLabel("Tags")).toHaveValue("Etiquetas");

  await page.getByRole("button", { name: "Ver prévia" }).click();
  const resumo = page.getByRole("list", { name: "Resumo da prévia" });
  await expect(resumo).toContainText("1 novo");
  await expect(resumo).toContainText("1 recusado");
  await expect(page.getByRole("list", { name: "Linhas recusadas" })).toContainText("Sem telefone");

  await page.getByRole("button", { name: "Importar 1 contato" }).click();
  await expect(page.getByText("Importação concluída")).toBeVisible();
  await page.getByRole("link", { name: "Ver contatos" }).click();
  await page.getByRole("searchbox", { name: /Buscar por nome/ }).fill("Teresa");
  await expect(page.locator(".crow[href]").first()).toContainText("Teresa Importada");
});

test("admin importa a conversa exportada do WhatsApp", async ({ page }) => {
  await openImport(page);
  await page.getByRole("tab", { name: "Histórico de conversas" }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "Conversa do WhatsApp com Bianca.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "12/03/2026 09:15 - Clínica Aurora: Olá, Bianca!\n" +
        "12/03/2026 09:16 - Bianca Moura: Oi! Queria remarcar\n" +
        "para sexta, pode ser?\n" +
        "12/03/2026 09:17 - Bianca Moura: <Mídia oculta>\n",
      "utf8",
    ),
  });
  // o nome do número conectado é reconhecido como a clínica
  await expect(page.getByRole("radio", { name: "Clínica Aurora" })).toBeChecked();
  await page.getByRole("searchbox").fill("Bianca");
  await page.getByRole("button", { name: /Bianca Moura/ }).click();
  await page.getByRole("button", { name: "Ver prévia" }).click();
  await expect(page.getByRole("list", { name: "Resumo da prévia" })).toContainText(
    "3 mensagens novas",
  );
  await page.getByRole("button", { name: "Importar 3 mensagens" }).click();
  await expect(page.getByText("Importação concluída")).toBeVisible();
  await expect(page.getByText(/entram como lidas/)).toBeVisible();
});

test("a importação cabe em 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page);
  await page.goto("/whatsapp/importar");
  // o submenu rola na horizontal: o módulo aberto fica à vista
  await expect(
    page.getByRole("navigation", { name: "WhatsApp" }).getByRole("link", { name: "Importação" }),
  ).toBeInViewport({ ratio: 1 });
  await page
    .locator('input[type="file"]')
    .setInputFiles(
      csv("Nome;Telefone;E-mail;Tags;Origem;Observações\nAna Teste;51990000078;;;;\n"),
    );
  await page.getByRole("button", { name: "Ver prévia" }).click();
  await expect(page.getByRole("list", { name: "Resumo da prévia" })).toBeVisible();
  for (const name of ["Ver prévia", "Importar 1 contato"]) {
    const box = await page.getByRole("button", { name }).boundingBox();
    expect(box?.height, name).toBeGreaterThanOrEqual(44);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("admin desfaz a importação e o contato criado sai de Contatos", async ({ page }) => {
  await openImport(page);
  await page
    .locator('input[type="file"]')
    .setInputFiles(csv("Nome;Celular\nUlisses Desfeito;(51) 99000-0079\n"));
  await page.getByRole("button", { name: "Ver prévia" }).click();
  await page.getByRole("button", { name: "Importar 1 contato" }).click();
  await expect(page.getByText("Importação concluída")).toBeVisible();

  await page.getByRole("button", { name: "Desfazer esta importação" }).click();
  const dialog = page.getByRole("dialog", { name: "Desfazer esta importação?" });
  await expect(dialog.getByRole("list", { name: "Sai do Nexo" })).toContainText("1 contato criado");
  await dialog.getByRole("button", { name: "Desfazer importação" }).click();
  await expect(page.getByText("Importação desfeita.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Últimas importações" })).toContainText(
    "Desfeita em",
  );

  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Contatos" })
    .click();
  await page.getByRole("searchbox", { name: /Buscar por nome/ }).fill("Ulisses");
  await expect(page.getByText("Nenhum contato com esses filtros")).toBeVisible();
});

test("a confirmação de desfazer cabe em 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page);
  await page.goto("/whatsapp/importar");
  await page
    .locator('input[type="file"]')
    .setInputFiles(csv("Nome;Telefone\nVera Teste;51990000080\n"));
  await page.getByRole("button", { name: "Ver prévia" }).click();
  await page.getByRole("button", { name: "Importar 1 contato" }).click();
  await page.getByRole("button", { name: "Desfazer esta importação" }).click();
  const dialog = page.getByRole("dialog", { name: "Desfazer esta importação?" });
  await expect(dialog.getByRole("list", { name: "Sai do Nexo" })).toBeVisible();
  for (const name of ["Cancelar", "Desfazer importação"]) {
    const box = await dialog.getByRole("button", { name }).boundingBox();
    expect(box?.height, name).toBeGreaterThanOrEqual(44);
    expect((box?.x ?? -1) + (box?.width ?? 0), name).toBeLessThanOrEqual(360);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
