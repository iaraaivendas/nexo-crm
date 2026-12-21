import { expect, type Page, test } from "@playwright/test";
import { ADMIN, login } from "./helpers.ts";

test.describe.configure({ timeout: 60_000 });

const USUARIO = { email: "helena@exemplo.com", password: ADMIN.password };

/** Muda o plano do modo mock antes de entrar (o banco em memória nasce no carregamento). */
async function loginNoPlano(page: Page, plano: "essencial" | "profissional" | "premium") {
  await page.goto("/login");
  await page.evaluate((p) => localStorage.setItem("nexoMockPlan", p), plano);
  await page.reload();
  await login(page);
}

async function abrirSecao(page: Page, secao: string) {
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Configurações" })
    .click();
  await page
    .getByRole("navigation", { name: "Seções de configuração" })
    .getByRole("link", { name: secao })
    .click();
}

test.afterEach(async ({ page }) => {
  await page
    .evaluate(() => {
      localStorage.removeItem("nexoMockPlan");
      localStorage.removeItem("nexoMockConnection");
    })
    .catch(() => undefined);
});

test("Essencial: Novo pipeline abre o aviso do plano e a lista continua com 2", async ({
  page,
}) => {
  await loginNoPlano(page, "essencial");
  await abrirSecao(page, "Funis");
  await expect(page.getByText("2 de 2 pipelines do plano Essencial")).toBeVisible();
  const lista = page.getByRole("list", { name: "Pipelines ativos" });
  await expect(lista.getByRole("listitem")).toHaveCount(2);

  await page.getByRole("button", { name: "Novo pipeline" }).click();
  const aviso = page.getByRole("dialog", { name: "Disponível no plano Profissional" });
  await expect(aviso).toBeVisible();
  await expect(aviso).toContainText("Peça ao responsável pela sua conta para mudar o plano.");
  await expect(aviso).not.toContainText("R$");
  await aviso.getByRole("button", { name: "Entendi" }).click();
  await expect(aviso).toBeHidden();
  await expect(lista.getByRole("listitem")).toHaveCount(2);

  // o mesmo aviso vale para convidar além do limite e para agentes
  await abrirSecao(page, "Time");
  await page.getByRole("button", { name: "Convidar pessoa" }).click();
  await expect(
    page.getByRole("dialog", { name: "Disponível no plano Profissional" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Entendi" }).click();

  await abrirSecao(page, "Agentes");
  await expect(page.getByText("A API de agentes não faz parte do plano Essencial.")).toBeVisible();
  await page.getByRole("button", { name: "Novo agente" }).click();
  await expect(
    page.getByRole("dialog", { name: "Disponível no plano Profissional" }),
  ).toBeVisible();
});

test("Funis: cria pipeline, adiciona etapa, reordena pelo teclado e arquiva", async ({ page }) => {
  await login(page);
  await abrirSecao(page, "Funis");
  const lista = page.getByRole("list", { name: "Pipelines ativos" });
  await expect(lista.getByRole("listitem")).toHaveCount(2);

  // etapa usada pela Ana: cadeado com a explicação
  const cadeado = page.getByRole("button", { name: "Pré-reservado: usada pela Ana" });
  await cadeado.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Usada pela Ana. Pode renomear, não apagar.");
  await expect(
    page.getByRole("textbox", { name: "Chave técnica de Pré-reservado" }),
  ).toBeDisabled();

  await page.getByRole("button", { name: "Novo pipeline" }).click();
  const dialogo = page.getByRole("dialog", { name: "Novo pipeline" });
  await dialogo.getByLabel("Nome").fill("Indicações");
  await dialogo.getByRole("button", { name: "Criar pipeline" }).click();
  await expect(lista.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "Etapas · Indicações" })).toBeVisible();

  const etapas = page.getByRole("list", { name: "Etapas de Indicações" });
  await expect(etapas.getByRole("listitem")).toHaveCount(3);
  await page.getByRole("button", { name: "Adicionar etapa" }).click();
  await expect(etapas.getByRole("listitem")).toHaveCount(4);
  await expect(etapas.getByRole("textbox", { name: "Nome da etapa" }).nth(2)).toBeFocused();
  await page.keyboard.type("Avaliação");
  await expect(page.getByRole("textbox", { name: "Chave técnica de Avaliação" })).toHaveValue(
    "avaliacao",
  );

  // a etapa nova entra antes de Perdido; leva para cima de Ganho pelo teclado
  const alca = page.getByRole("button", { name: "Mover Avaliação" });
  await alca.focus();
  // cada tecla só vale depois que a tela anuncia o passo anterior; mais rápido que isso ela se perde
  const anuncio = (texto: string) => expect(page.getByText(texto, { exact: true })).toBeAttached();
  await page.keyboard.press("Space");
  await anuncio("Avaliação sobre a posição 3.");
  await page.keyboard.press("ArrowUp");
  await anuncio("Avaliação sobre a posição 2.");
  await page.keyboard.press("Space");
  await anuncio("Avaliação solta na posição 2.");
  await expect
    .poll(() =>
      etapas
        .getByRole("textbox", { name: "Nome da etapa" })
        .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value)),
    )
    .toEqual(["Novo", "Avaliação", "Ganho", "Perdido"]);

  await page.getByRole("button", { name: "Salvar etapas" }).click();
  await expect(page.getByText("Etapas de Indicações salvas.")).toBeVisible();
  await expect(lista.getByRole("listitem").filter({ hasText: "Indicações" })).toContainText(
    "4 etapas",
  );

  await page.getByRole("button", { name: "Arquivar pipeline" }).click();
  await page
    .getByRole("dialog", { name: "Arquivar Indicações?" })
    .getByRole("button", { name: "Arquivar pipeline" })
    .click();
  await expect(lista.getByRole("listitem")).toHaveCount(2);
  const arquivados = page.getByRole("button", { name: /1 pipeline arquivado/ });
  await arquivados.click();
  await expect(arquivados).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("list", { name: "Pipelines arquivados" })).toContainText(
    "Indicações",
  );
});

test("Time e Conexões: convida, cancela convite e lê o QR do número", async ({ page }) => {
  await login(page);
  await abrirSecao(page, "Time");
  await page.getByRole("button", { name: "Convidar pessoa" }).click();
  const convite = page.getByRole("dialog", { name: "Convidar pessoa" });
  await convite.getByLabel("E-mail").fill("nova@exemplo");
  await convite.getByRole("button", { name: "Enviar convite" }).click();
  await expect(convite.getByRole("alert")).toHaveText(
    "Digite um e-mail válido, como nome@empresa.com.",
  );
  await convite.getByLabel("E-mail").fill("nova@exemplo.com");
  await convite.getByText("Admin", { exact: true }).click();
  await convite.getByRole("button", { name: "Enviar convite" }).click();
  const pendentes = page.getByRole("list", { name: "Convites pendentes" });
  await expect(pendentes).toContainText("nova@exemplo.com");
  await pendentes
    .getByRole("listitem")
    .filter({ hasText: "nova@exemplo.com" })
    .getByRole("button", { name: "Cancelar convite" })
    .click();
  await expect(pendentes).not.toContainText("nova@exemplo.com");

  await abrirSecao(page, "Conexões");
  const numero = page.getByRole("listitem").filter({ hasText: "aurora-zona-sul" });
  await expect(numero).toContainText("Desconectado");
  await numero.getByRole("button", { name: "Conectar" }).click();
  const qr = page.getByRole("dialog", { name: "Conectar WhatsApp" });
  await expect(qr.getByRole("img", { name: "QR code para conectar o WhatsApp" })).toBeVisible();
  // o mock conecta depois de algumas renovações do código
  await expect(page.getByRole("dialog", { name: "WhatsApp conectado" })).toBeVisible({
    timeout: 25_000,
  });
  await page.getByRole("button", { name: "Concluir" }).click();
  await expect(numero).toContainText("Conectado");
});

test("Conexões: a faixa do WhatsApp continua enquanto o QR não é lido", async ({ page }) => {
  await page.goto("/login");
  await page.evaluate(() => localStorage.setItem("nexoMockConnection", "disconnected"));
  await page.reload();
  await login(page);
  const faixa = page.locator(".conn-banner");
  await expect(faixa).toContainText("WhatsApp desconectado");

  await abrirSecao(page, "Conexões");
  const numero = page.getByRole("listitem").filter({ hasText: "aurora-principal" });
  await numero.getByRole("button", { name: "Conectar" }).click();
  const qr = page.getByRole("dialog", { name: "Conectar WhatsApp" });
  await expect(qr.getByRole("img", { name: "QR code para conectar o WhatsApp" })).toBeVisible();
  await qr.getByText("Fechar", { exact: true }).click();
  await expect(qr).toBeHidden();

  // conectando: nada sai nem chega até ler o QR, então a faixa continua
  await expect(faixa).toContainText("aguardando a leitura do QR code");
  await expect(faixa.getByRole("link", { name: "Ver QR code" })).toBeVisible();
  await expect(numero).toContainText("Conectando");
});

test("Agenda e unidades, Minha conta e Organização", async ({ page }) => {
  await login(page);
  await abrirSecao(page, "Agenda e unidades");
  await page.getByLabel("Segunda, intervalo 1: fecha às").fill("08:00");
  await page.getByRole("button", { name: "Salvar unidade" }).click();
  await expect(
    page.getByText("Segunda: o fim (08:00) precisa vir depois do início (09:00)."),
  ).toBeVisible();
  await page.getByLabel("Segunda, intervalo 1: fecha às").fill("18:00");
  await page.getByRole("switch", { name: "Domingo: aberta" }).click();
  await page.getByRole("button", { name: "Salvar unidade" }).click();
  await expect(page.getByText("Unidade Centro salva.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Centro/ })).toContainText("dom");

  await abrirSecao(page, "Minha conta e Google");
  await expect(page.getByText("o app não foi verificado")).toBeVisible();
  await page.getByRole("button", { name: "Conectar Google Calendar" }).click();
  await expect(page.getByText("Google Calendar conectado.")).toBeVisible();
  await expect(page).toHaveURL(/\/configuracoes\/minha-conta$/);
  const agenda = page.getByLabel("Agenda que recebe os agendamentos");
  await expect(agenda).toBeEnabled();
  await agenda.selectOption({ label: "Pessoal" });
  await expect(page.getByText("Agendamentos vão para Pessoal.")).toBeVisible();
  await page.getByRole("button", { name: "Desconectar Google" }).click();
  await page
    .getByRole("dialog", { name: "Desconectar o Google Calendar?" })
    .getByRole("button", { name: "Desconectar Google" })
    .click();
  await expect(page.getByRole("button", { name: "Conectar Google Calendar" })).toBeVisible();

  await abrirSecao(page, "Organização");
  await expect(page.getByRole("heading", { name: "Plano: Premium" })).toBeVisible();
  await expect(page.getByText("Para mudar o plano, fale com a I.Ara.")).toBeVisible();
  await expect(page.locator(".cfg-main")).not.toContainText("R$");
  await page.getByLabel("Nome", { exact: true }).fill("Clínica Aurora Centro");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.getByText("Organização salva.")).toBeVisible();
});

test("Usuário sem papel de admin só vê Minha conta", async ({ page }) => {
  await login(page, USUARIO);
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Configurações" })
    .click();
  await expect(page).toHaveURL(/\/configuracoes\/minha-conta/);
  const secoes = page.getByRole("navigation", { name: "Seções de configuração" });
  await expect(secoes.getByRole("link")).toHaveCount(1);
  await page.goto("/configuracoes/funis");
  await expect(page.getByText("Só quem é admin muda esta configuração")).toBeVisible();
});

test("Configurações cabem em 360px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page);
  for (const path of [
    "/configuracoes/time",
    "/configuracoes/funis",
    "/configuracoes/conexoes",
    "/configuracoes/agenda",
    "/configuracoes/minha-conta",
    "/configuracoes/organizacao",
    "/configuracoes/agentes",
  ]) {
    await page.goto(path);
    await expect(page.locator(".cfg-card").first()).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
