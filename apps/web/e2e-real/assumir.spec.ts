import { expect, type Page, test } from "@playwright/test";

/**
 * Assumir cala a Ana, de ponta a ponta: API de verdade, entrega do worker e um n8n falso
 * (apps/api/test/e2e-server.ts). Usa só a terceira conversa semeada, para não mexer nas outras.
 */
const ADMIN = { email: "admin@exemplo.com", password: "senha-de-teste-123" };
const CONTROL = "http://localhost:3001";
const PHONE = "+5551900000003";

type N8nState = { up: boolean; received: { auth: string | null; body: Record<string, unknown> }[] };
const n8nState = async () => (await (await fetch(`${CONTROL}/n8n`)).json()) as N8nState;
const setN8n = (up: boolean) =>
  fetch(`${CONTROL}/n8n`, { method: "POST", body: JSON.stringify({ up }) });

async function openBruna(page: Page) {
  const { conversations } = (await (await fetch(`${CONTROL}/state`)).json()) as {
    conversations: string[];
  };
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(ADMIN.email);
  await page.getByLabel("Senha").fill(ADMIN.password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Painel" })).toBeVisible();
  await page.goto(`/caixa/${conversations[2]}`);
  await expect(page.getByRole("log", { name: "Mensagens" })).toContainText("Oi, sou a Bruna");
}

test.afterEach(async () => {
  await setN8n(true);
});

test("Assumir avisa o n8n, a tela só diz 'em silêncio' com a confirmação e Devolver desfaz", async ({
  page,
}) => {
  await openBruna(page);
  const before = (await n8nState()).received.length;
  await expect(
    page.getByText("Se a Ana estiver respondendo este contato, assuma para ela parar."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Assumir conversa" }).click();
  await expect(page.getByText("Você assumiu a conversa.")).toBeVisible();
  await expect(page.getByText("Ana em silêncio.")).toBeVisible();

  const assumed = (await n8nState()).received.slice(before);
  expect(assumed).toHaveLength(1);
  expect(assumed[0]?.auth).toBe("Bearer nexo_wh_e2e-segredo-de-teste");
  expect(assumed[0]?.body).toMatchObject({
    evento: "conversa.assumida",
    telefone: PHONE,
    atendimento_humano: true,
    por: { nome: "Admin Teste" },
    renovacao: false,
  });

  await page.getByRole("button", { name: "Devolver para a Ana" }).click();
  await expect(page.getByText("Você assumiu a conversa.")).toHaveCount(0);
  await expect.poll(async () => (await n8nState()).received.length).toBe(before + 2);
  const back = (await n8nState()).received.at(-1);
  expect(back?.body).toMatchObject({
    evento: "conversa.devolvida",
    telefone: PHONE,
    atendimento_humano: false,
  });
  expect(back?.body.event_id).not.toBe(assumed[0]?.body.event_id);
  // entregue, a faixa de devolução some
  await expect(page.getByText(/Devolvendo para a Ana/)).toHaveCount(0);
});

test("n8n fora: a tela mostra a falha e o aviso chega quando o n8n volta", async ({ page }) => {
  await openBruna(page);
  // A conversa pode ter voltado para a Ana no teste anterior; o botão aparece nos dois casos.
  await setN8n(false);
  const before = (await n8nState()).received.length;
  await page.getByRole("button", { name: "Assumir conversa" }).click();
  await expect(page.getByText("O aviso não chegou à Ana. Tentando de novo.")).toBeVisible();
  await expect(page.getByText("O n8n respondeu 503.")).toBeVisible();
  await expect(page.getByText("Ana em silêncio.")).toHaveCount(0);

  await setN8n(true);
  await expect(page.getByText("Ana em silêncio.")).toBeVisible({ timeout: 20_000 });
  const arrived = (await n8nState()).received.slice(before);
  expect(arrived).toHaveLength(1);
  expect(arrived[0]?.body).toMatchObject({ evento: "conversa.assumida", telefone: PHONE });

  // deixa a conversa como estava
  await page.getByRole("button", { name: "Devolver para a Ana" }).click();
  await expect(page.getByText("Você assumiu a conversa.")).toHaveCount(0);
});
