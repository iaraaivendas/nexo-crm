import { expect, type Page, test } from "@playwright/test";

/**
 * Régua visual da fase 1: as peças de base (classes de app.css) têm de ficar iguais
 * às peças do clone do Funil. O clone é medido na tela, então nenhum número é chutado.
 */

const PROPS = [
  "borderRadius",
  "height",
  "width",
  "backgroundColor",
  "color",
  "borderTopColor",
  "borderTopWidth",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "boxShadow",
  "paddingLeft",
  "textOverflow",
  "overflowX",
  "overflowY",
  "maxHeight",
  "outlineColor",
  "opacity",
  "transitionDuration",
] as const;

type Style = Record<(typeof PROPS)[number], string>;

/** Abre o app já logado (sessão do mock), sem passar pelo formulário. */
async function open(page: Page, path: string) {
  await page.goto("/login");
  await page.evaluate(() => localStorage.setItem("nexoMockSession", "u_rafael"));
  await page.goto(path);
  await page.locator(".app-content").first().waitFor();
}

/** Estilo computado do primeiro elemento que casa com o seletor (peça do clone). */
async function ref(page: Page, selector: string, pseudo?: string): Promise<Style> {
  const el = page.locator(selector).first();
  await el.waitFor();
  return el.evaluate(
    (node, [props, ps]) => {
      const cs = getComputedStyle(node, ps ?? null);
      return Object.fromEntries((props as string[]).map((p) => [p, cs[p as never] as string]));
    },
    [PROPS as unknown as string[], pseudo] as const,
  ) as Promise<Style>;
}

/** Injeta o HTML dentro do conteúdo da tela, lê o estilo do primeiro filho e remove. */
async function probe(page: Page, html: string, selector?: string): Promise<Style> {
  return page.evaluate(
    ([markup, props, sel]) => {
      const host = document.createElement("div");
      host.style.cssText = "position:fixed;left:0;top:0;width:100vw;visibility:hidden;z-index:-1";
      host.innerHTML = markup as string;
      (document.querySelector(".app-content") ?? document.body).appendChild(host);
      const node = (sel ? host.querySelector(sel as string) : host.firstElementChild) as Element;
      const cs = getComputedStyle(node);
      const out = Object.fromEntries((props as string[]).map((p) => [p, cs[p as never] as string]));
      host.remove();
      return out;
    },
    [html, PROPS as unknown as string[], selector ?? null] as const,
  ) as Promise<Style>;
}

function same(p: Style, r: Style, keys: (keyof Style)[]) {
  // o Tailwind soma camadas de sombra vazias (anéis) antes da sombra real: elas não aparecem
  const clean = (k: keyof Style, v: string) =>
    k === "boxShadow"
      ? v
          .split(/,\s*(?![^()]*\))/)
          .filter((x) => !x.startsWith("rgba(0, 0, 0, 0) 0px 0px 0px 0px"))
          .join(", ")
      : v;
  const pick = (o: Style) => Object.fromEntries(keys.map((k) => [k, clean(k, o[k])]));
  expect(pick(p)).toEqual(pick(r));
}

/** Abre o formulário "Criar novo card" do Funil (peças de referência do clone). */
async function openCreateForm(page: Page) {
  await open(page, "/funil");
  await page.getByRole("button", { name: "Criar novo card" }).first().click();
  await page.locator("[role=dialog]").first().waitFor();
}

test.describe("botões no formato do clone", () => {
  test("primário igual ao botão principal do clone", async ({ page }) => {
    await openCreateForm(page);
    const r = await ref(page, "[role=dialog] button.bg-primary.rounded-full");
    const p = await probe(page, '<button class="btn btn--primary">Salvar</button>');
    same(p, r, ["borderRadius", "height", "backgroundColor", "color", "fontSize", "fontWeight"]);
  });

  test("padrão igual ao botão secundário do clone", async ({ page }) => {
    await open(page, "/funil");
    await page.locator("[data-deal-id]").first().click();
    const r = await ref(page, "button.rounded-full.border-line");
    const p = await probe(page, '<button class="btn">Cancelar</button>');
    same(p, r, ["borderRadius", "borderTopColor", "color"]);
    expect(p.height).toBe("40px");
  });

  test("pequeno é pílula de 32px", async ({ page }) => {
    await open(page, "/contatos");
    const p = await probe(page, '<button class="btn btn--sm">Filtrar</button>');
    expect(p.height).toBe("32px");
    expect(Number.parseFloat(p.borderRadius)).toBeGreaterThanOrEqual(16);
  });

  test("perigo e desabilitado continuam distinguíveis", async ({ page }) => {
    await open(page, "/contatos");
    const d = await probe(page, '<button class="btn btn--danger">Excluir</button>');
    expect(d.color).toBe("rgb(179, 38, 30)");
    const off = await probe(page, '<button class="btn btn--primary" disabled>Salvar</button>');
    expect(off.opacity).toBe("0.55");
  });
});

test.describe("campo, chip e cartão no formato do clone", () => {
  test("campo igual ao campo do clone", async ({ page }) => {
    await openCreateForm(page);
    const r = await ref(page, "[role=dialog] input");
    const p = await probe(page, '<input class="input">');
    same(p, r, ["borderRadius", "height", "borderTopColor", "fontSize"]);
  });

  test("campo no celular mantém 44px e 16px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/contatos");
    const p = await probe(page, '<input class="input">');
    expect(p.height).toBe("44px");
    expect(p.fontSize).toBe("16px");
  });

  test("chip com o raio do chip do clone", async ({ page }) => {
    await open(page, "/funil");
    const r = await ref(page, "[data-deal-id] span.rounded.leading-4");
    const p = await probe(page, '<span class="chip chip-ok">Confirmado</span>');
    same(p, r, ["borderRadius", "fontSize"]);
  });

  test("chip longo corta com reticências", async ({ page }) => {
    await open(page, "/contatos");
    const p = await probe(
      page,
      '<span class="chip chip-mute" style="width:80px">texto bem comprido de exemplo</span>',
    );
    expect(p.textOverflow).toBe("ellipsis");
  });

  test("cartão com o raio do card do clone", async ({ page }) => {
    await open(page, "/funil");
    const r = await ref(page, "[data-deal-id]");
    const p = await probe(page, '<div class="card">x</div>');
    same(p, r, ["borderRadius"]);
  });
});

test.describe("janelas no formato do clone", () => {
  test("janela igual à janela do clone", async ({ page }) => {
    await openCreateForm(page);
    const r = await ref(page, '[class*="md:shadow-2xl"]');
    const p = await probe(page, '<div class="dialog">x</div>');
    same(p, r, ["borderRadius", "boxShadow", "backgroundColor", "borderTopWidth"]);
  });

  test("janela ocupa a tela no celular e rola", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/contatos");
    const p = await probe(
      page,
      '<div class="dialog-frame"><div class="dialog">x</div></div>',
      ".dialog",
    );
    expect(p.width).toBe("390px");
    expect(p.borderRadius).toBe("0px");
    expect(p.overflowY).toBe("auto");
    expect(p.maxHeight).toBe("844px");
  });

  test("painel lateral com fundo branco", async ({ page }) => {
    await open(page, "/contatos");
    const p = await probe(page, '<div class="sheet">x</div>');
    expect(p.backgroundColor).toBe("rgb(255, 255, 255)");
  });
});

test("títulos usam a mesma fonte do corpo", async ({ page }) => {
  await open(page, "/contatos");
  const body = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  for (const cls of ["page-title", "section-title", "brand-name", "serif"]) {
    const p = await probe(page, `<h2 class="${cls}">Título</h2>`);
    expect(p.fontFamily, cls).toBe(body);
  }
  const title = await probe(page, '<h1 class="page-title">Contatos</h1>');
  expect(title.fontWeight).toBe("600");
});

test.describe("abas com o sublinhado do clone", () => {
  test("aba ativa com o sublinhado do clone", async ({ page }) => {
    await open(page, "/funil");
    const under = await ref(page, "[role=tab][aria-selected=true]", "::after");
    const label = await ref(page, "[role=tab][aria-selected=true]");
    await page.goto("/caixa");
    const bar = await ref(page, ".t-tabs");
    const pill = await ref(page, ".t-tabs-pill");
    const active = await ref(page, ".t-tab[aria-selected=true]");
    expect(bar.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(pill.height).toBe("2px");
    expect(pill.backgroundColor).toBe(under.backgroundColor);
    expect(active.color).toBe(label.color);
  });

  test("abas rolam no celular", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/caixa");
    // Na Caixa quem rola é a .caixa-tabs (setas e roda do mouse); a faixa .t-tabs fica inteira dentro.
    const bar = await ref(page, ".caixa-tabs");
    expect(bar.overflowX).toBe("auto");
  });

  test("sublinhado sem animação com movimento reduzido", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "/caixa");
    const pill = await ref(page, ".t-tabs-pill");
    expect(pill.transitionDuration).toBe("0s");
  });
});

test.describe("barra inferior do celular branca", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/contatos");
  });

  test("barra inferior com o fundo da barra de cima", async ({ page }) => {
    const top = await ref(page, "header.app-topbar");
    const nav = await ref(page, ".bottom-nav");
    const active = await ref(page, ".bottom-link[aria-current=page]");
    expect(nav.backgroundColor).toBe(top.backgroundColor);
    expect(active.color).toBe("rgb(27, 42, 46)");
  });

  test("foco visível na barra branca", async ({ page }) => {
    await page.keyboard.press("Tab");
    const link = page.locator(".bottom-link").first();
    await link.focus();
    const outline = await link.evaluate((el) => getComputedStyle(el).outlineColor);
    expect(outline).not.toBe("rgb(255, 255, 255)");
    expect(outline).toBe("rgb(14, 110, 99)");
  });
});
