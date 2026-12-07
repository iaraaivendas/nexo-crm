import { expect, test } from "@playwright/test";
import { login, SUPERADMIN } from "./helpers.ts";

test.describe.configure({ timeout: 60_000 });

test("Superadmin cria organização com plano e entra como", async ({ page }) => {
  await login(page, SUPERADMIN, "Organizações");
  const lista = page.getByRole("list", { name: "Lista de organizações" });
  await expect(lista.getByRole("listitem")).toHaveCount(3);

  await page.getByRole("button", { name: "Nova organização" }).click();
  const dialogo = page.getByRole("dialog", { name: "Nova organização" });
  await dialogo.getByLabel("Nome").fill("Clínica Nova Era");
  await expect(dialogo.getByLabel("Endereço")).toHaveValue("clinica-nova-era");
  await dialogo.getByLabel("E-mail do admin").fill("dona@novaera.com");
  await dialogo.getByText("Profissional", { exact: true }).click();
  await expect(dialogo).not.toContainText("R$");
  await dialogo.getByRole("button", { name: "Criar organização" }).click();
  await expect(page.getByText("Clínica Nova Era criada. Convite de admin enviado")).toBeVisible();
  const nova = lista.getByRole("listitem").filter({ hasText: "Clínica Nova Era" });
  await expect(nova).toContainText("Profissional");
  await expect(nova).toContainText("Sem número");

  // endereço repetido
  await page.getByRole("button", { name: "Nova organização" }).click();
  await dialogo.getByLabel("Nome").fill("Clínica Aurora");
  await dialogo.getByLabel("E-mail do admin").fill("outra@exemplo.com");
  await dialogo.getByRole("button", { name: "Criar organização" }).click();
  await expect(dialogo.getByText("Esse endereço já está em uso. Escolha outro.")).toBeVisible();
  await dialogo.getByRole("button", { name: "Cancelar" }).click();

  await page.getByRole("button", { name: "Entrar como superadmin em Odonto Sorriso Leve" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Painel" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Principal" }).first()).toContainText(
    "Odonto Sorriso Leve",
  );
});

test("Superadmin: agente com chave mostrada uma vez, revogação e limites do plano", async ({
  page,
}) => {
  await login(page, SUPERADMIN, "Organizações");
  await page.getByRole("link", { name: "Clínica Aurora", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Clínica Aurora" })).toBeVisible();

  await page.getByRole("button", { name: "Novo agente" }).click();
  const dialogo = page.getByRole("dialog", { name: "Novo agente" });
  await dialogo.getByLabel("Nome").fill("Lia");
  await expect(dialogo.getByLabel("Funil que ele move")).toHaveValue(/.+/);
  await dialogo.getByRole("button", { name: "Criar agente" }).click();
  const chave = page.getByRole("dialog", { name: "Chave de API de Lia" });
  await expect(chave).toBeVisible();
  await expect(chave.locator("code")).toHaveText(/^nexo_[A-Za-z0-9]{40}$/);
  await chave.getByRole("button", { name: "Já guardei" }).click();
  await expect(chave).toBeHidden();
  await expect(page.getByRole("article", { name: "Lia" })).toBeVisible();
  // depois de fechada, só o prefixo fica na tela
  await expect(page.locator("code")).toHaveCount(0);

  await page.getByRole("button", { name: "Revogar a chave nexo_a8F2kQ9" }).click();
  await page
    .getByRole("dialog", { name: /Revogar a chave nexo_a8F2kQ9/ })
    .getByRole("button", { name: "Revogar chave" })
    .click();
  await expect(page.getByText("Chave nexo_a8F2kQ9… revogada.")).toBeVisible();
  await expect(
    page.getByRole("article", { name: "Ana" }).getByText("revogada", { exact: true }),
  ).toHaveCount(2);

  // Essencial: agentes e segundo número abrem o aviso do plano
  await page.getByRole("link", { name: "Organizações", exact: true }).click();
  await page.getByRole("link", { name: "Studio Bela Forma", exact: true }).click();
  await expect(page.getByText("O plano Essencial não inclui a API de agentes.")).toBeVisible();
  await page.getByRole("button", { name: "Novo agente" }).click();
  await expect(
    page.getByRole("dialog", { name: "Disponível no plano Profissional" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Entendi" }).click();
  await page.getByRole("button", { name: "Vincular número" }).click();
  await expect(
    page.getByRole("dialog", { name: "Disponível no plano Profissional" }),
  ).toBeVisible();
});

test("Saúde: reprocessar tira o evento da lista", async ({ page }) => {
  await login(page, SUPERADMIN, "Organizações");
  await page
    .getByRole("navigation", { name: "Seções do superadmin" })
    .getByRole("link", { name: "Saúde" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Saúde" })).toBeVisible();
  const eventos = page.getByRole("list", { name: "Eventos com erro" });
  await expect(eventos.getByRole("listitem")).toHaveCount(4);
  await page.getByRole("button", { name: "Reprocessar lead.updated de Clínica Aurora" }).click();
  await expect(page.getByText("Evento lead.updated reprocessado.")).toBeVisible();
  await expect(eventos.getByRole("listitem")).toHaveCount(3);
});

test("Superadmin cabe em 360px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page, SUPERADMIN, "Organizações");
  for (const path of [
    "/superadmin/organizacoes",
    "/superadmin/organizacoes/org_aurora",
    "/superadmin/saude",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("");
    await expect(page.locator(".card").first()).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
