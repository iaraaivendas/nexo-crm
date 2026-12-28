# Visual do clone em todas as telas — Fase 1 (troca geral de estilo) — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer as peças de base do CRM (botão, campo, chip, cartão, janela, títulos, abas e barra inferior do celular) terem os mesmos valores visuais do clone do Funil, sem mexer na marcação das telas.

**Architecture:** Toda a troca acontece em `apps/web/src/styles/app.css`, `apps/web/src/styles/transitions.css` e `apps/web/src/index.css`. Os componentes de `components/ui` só aplicam essas classes, então eles herdam a mudança sozinhos. A régua é o próprio clone rodando: um teste e2e mede o estilo computado das peças do Funil (referência) e o de cada classe de base, e exige que sejam iguais. Assim nenhum número é chutado.

**Tech Stack:** React 19, Tailwind v4 (tokens em `@theme` no `index.css`), CSS próprio em `app.css`/`transitions.css`, Playwright e2e (porta 5199, `VITE_MOCKS=1`), Biome, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-14-visual-pipefy-todas-telas-design.md` (aprovado pelo Matheus em 14/12/2026)

## Global Constraints

- Única referência visual: o clone do Funil feito com a reanimate (`components/pipefy/*` e `routes/_app/funil.tsx`). Nada do mega prompt.
- Fase 1 não muda marcação de tela. A única exceção prevista é tirar a classe `on-dark` da barra inferior em `components/app-shell.tsx`.
- O Funil (`routes/_app/funil.tsx`, `components/pipefy/*`) não muda.
- Peça sem equivalente no clone mantém cor e significado e só ganha o formato do clone (decisão 1 da spec).
- As animações continuam. A pílula deslizante das abas continua deslizando, agora como sublinhado.
- Nenhuma dependência nova. Remover `@fontsource/fraunces` é permitido e é a única mudança de dependência.
- Ramo `feat/visual-pipefy-telas`, criado a partir de `feat/funil-visual`. Nada vai para o servidor e não há push sem pedido do Matheus.
- Textos em pt-BR com acento.
- Máquina com 8 GB: rode os testes um pacote por vez.
- Antes de dizer que terminou: lint, typecheck, unitários e e2e passando, com a saída mostrada.
- Commits no padrão convencional, terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Botão desabilitado e botão de perigo no formato pílula.** Precisam continuar distinguíveis: opacidade 0.55 e cor `--danger`. O teste fica na Task 1.
2. **Janela em tela cheia no celular com conteúdo longo.** Ela precisa rolar e manter o fechar alcançável: `overflow: auto` e `max-height` igual à altura da tela em 390px. O teste fica na Task 3.
3. **Foco visível na barra inferior branca.** A regra de foco antiga só valia em `.on-dark` e o anel não pode ficar branco sobre branco. O teste fica na Task 6.
4. **Abas que transbordam no celular.** `.t-tabs` continua com rolagem horizontal, e o sublinhado continua sem animação com `prefers-reduced-motion`. O teste fica na Task 5.
5. **Chip com texto longo.** Continua cortando com reticências depois da troca de raio. O teste fica na Task 2.

---

## Mapa de arquivos

| Arquivo | Papel nesta fase |
|---|---|
| `apps/web/e2e/visual-base.spec.ts` (novo) | Régua: compara o estilo computado das classes de base com as peças do clone no `/funil` |
| `apps/web/src/styles/app.css` | `.btn*`, `.input`, `.chip*`, `.card`, `.dialog*`, `.dialog-frame`, `.sheet`, `.page-title`, `.section-title`, `.bottom-nav`, `.bottom-link` |
| `apps/web/src/styles/transitions.css:709-760` | `.t-tabs`, `.t-tab`, `.t-tabs-pill` (pílula vira sublinhado) |
| `apps/web/src/index.css` | `--font-title` passa a ser a IBM Plex Sans; saem os imports da Fraunces; `--tabs-*` |
| `apps/web/src/components/app-shell.tsx:286` | tirar `on-dark` da barra inferior |
| `apps/web/src/components/{page-header,config/parts,painel/widget}.tsx` | só os comentários que citam Fraunces |
| `apps/web/package.json` | sai `@fontsource/fraunces` |

## O teste-régua (usado por todas as tasks)

`apps/web/e2e/visual-base.spec.ts` usa os helpers e o login de `e2e/helpers.ts`, como os outros specs. Ele define três funções:

- `ref(page, selector, pseudo?) → Promise<Record<string,string>>`: o estilo computado (`getComputedStyle(el, pseudo)`) do primeiro elemento do clone que casa com o seletor.
- `probe(page, html) → Promise<Record<string,string>>`: injeta `html` num contêiner fixo fora da tela dentro de `<main>`, lê o estilo computado do primeiro filho e remove o contêiner. Isso mede a classe pura, sem depender de qual tela usa a classe.
- `PROPS`: a lista de propriedades lidas (`borderRadius`, `height`, `backgroundColor`, `color`, `borderTopColor`, `borderTopWidth`, `fontFamily`, `fontSize`, `fontWeight`, `boxShadow`, `paddingLeft`, `textOverflow`, `overflowY`, `maxHeight`, `width`, `outlineColor`).

As referências do clone ficam no `/funil` a 1440×900. Os seletores são o ponto de partida; se algum não casar, ajuste-o para o mesmo elemento descrito:

| Peça do clone | Como chegar | Seletor |
|---|---|---|
| Botão principal | clicar em "Criar novo card" | `[role=dialog] button.bg-primary.rounded-full` |
| Botão secundário | abrir um card (`[data-deal-id]`) | `button.rounded-full.border-line` |
| Campo | formulário "Criar novo card" | `[role=dialog] input` (primeiro) |
| Janela | formulário "Criar novo card" | `[class*="md:shadow-2xl"]` |
| Chip | quadro | o `Chip` de `parts.tsx` dentro de `[data-deal-id]` |
| Cartão | quadro | `[data-deal-id]` |
| Aba ativa | barra de visualização | `[role=tab][aria-selected=true]`, pseudo `::after` |
| Barra de cima | qualquer tela | `header.app-topbar` |

Rodar o spec: `cd /c/dev/nexo/apps/web && pnpm e2e visual-base`. O webServer do `playwright.config.ts` sobe sozinho na porta 5199 com mocks, e `reuseExistingServer` está ligado.

A primeira execução de cada teste falha mostrando os valores do clone (`Expected`). Esses são os valores a escrever no CSS. Nenhum valor deste plano vem de memória, a não ser os que a spec fixa.

---

### Task 1: Ramo, fotos de "antes", régua e botões

**Files:**
- Create: `apps/web/e2e/visual-base.spec.ts`
- Modify: `apps/web/src/styles/app.css:153-240` (`.btn` até `.btn:active`)

**Interfaces:**
- Produz: `ref`, `probe` e `PROPS` em `visual-base.spec.ts`, usados pelas tasks 2 a 6. Cada task acrescenta um `test.describe` ao mesmo arquivo.

- [ ] **Step 1: Conferir o ramo**

Run: `cd /c/dev/nexo && git branch --show-current` (o ramo já foi criado junto com este plano)
Expected: `feat/visual-pipefy-telas`

- [ ] **Step 2: Fotografar o "antes"**

Run: `cd /c/dev/nexo/apps/web && SHOTS=1 pnpm e2e screenshots`. Depois copie `e2e/screenshots/` para `<scratchpad>/antes/`.
Expected: 23 telas × 2 tamanhos fotografadas, sem falha.

- [ ] **Step 3: Escrever os testes de botão (falhando)**

```ts
test.describe("botões no formato do clone", () => {
  test("primário igual ao botão principal do clone", async ({ page }) => {
    // /funil → "Criar novo card" → ref do botão principal
    const r = await ref(page, '[role=dialog] button.bg-primary.rounded-full');
    const p = await probe(page, '<button class="btn btn--primary">Salvar</button>');
    for (const k of ["borderRadius", "height", "backgroundColor", "color", "fontSize", "fontWeight"])
      expect(p[k], k).toBe(r[k]);
  });
  test("padrão igual ao botão secundário do clone", async ({ page }) => {
    const r = await ref(page, "button.rounded-full.border-line");
    const p = await probe(page, '<button class="btn">Cancelar</button>');
    for (const k of ["borderRadius", "borderTopColor", "color"]) expect(p[k], k).toBe(r[k]);
    expect(p.height).toBe("40px");
  });
  test("pequeno é pílula de 32px", async ({ page }) => {
    const p = await probe(page, '<button class="btn btn--sm">Filtrar</button>');
    expect(p.height).toBe("32px");
    expect(Number.parseFloat(p.borderRadius)).toBeGreaterThanOrEqual(16);
  });
  test("perigo e desabilitado continuam distinguíveis", async ({ page }) => {
    const d = await probe(page, '<button class="btn btn--danger">Excluir</button>');
    expect(d.color).toBe("rgb(179, 38, 30)"); // --danger #b3261e
    const off = await probe(page, '<button class="btn btn--primary" disabled>Salvar</button>');
    expect(off.opacity).toBe("0.55");
  });
});
```

(`opacity` entra em `PROPS`.)

- [ ] **Step 4: Rodar e ver falhar**

Run: `pnpm e2e visual-base`
Expected: FAIL nos 3 primeiros testes. O `Expected` mostra os valores do clone (raio de pílula, 40px). O 4º passa.

- [ ] **Step 5: Implementar em `app.css`**

- `.btn`: `--btn-h: 40px`, `border-radius: 9999px`, borda `var(--line)`, padding `0 16px`, fonte com o tamanho e o peso medidos no Step 4.
- `.btn--sm`: `--btn-h: 32px`, padding `0 12px`, fonte 13px.
- `.btn--primary:hover`: fundo `var(--color-primary-hover)`.
- `.btn--icon`: segue redondo, porque o raio de pílula com largura igual à altura dá um círculo.

- [ ] **Step 6: Rodar e ver passar**

Run: `pnpm e2e visual-base`
Expected: 4 passed.

- [ ] **Step 7: Commit**

```bash
git add apps/web/e2e/visual-base.spec.ts apps/web/src/styles/app.css
git commit -m "feat(web): botões no formato pílula do clone do Funil"
```

### Task 2: Campo, chip e cartão

**Files:**
- Modify: `apps/web/src/styles/app.css:257-300` (`.input`), `:353-358` (`.card`), `:393-435` (`.chip*`), `:2627` (`.chip--sm`)
- Test: `apps/web/e2e/visual-base.spec.ts`

**Interfaces:**
- Consome: `ref`, `probe` e `PROPS` da Task 1.

- [ ] **Step 1: Escrever os testes (falhando)**

- `"campo igual ao campo do clone"`: `probe('<input class="input">')` contra `ref('[role=dialog] input')` em `borderRadius`, `height`, `borderTopColor` e `fontSize`, a 1440px.
- `"campo no celular mantém 44px e 16px"`: a 390px, a altura é `44px` e a fonte `16px`. É a regra contra o zoom do iPhone, mantida de propósito.
- `"chip com o raio do chip do clone"`: `probe('<span class="chip chip-ok">Confirmado</span>')` contra o Chip do card, em `borderRadius` e `fontSize`.
- `"chip longo corta com reticências"`: `probe('<span class="chip chip-mute" style="width:80px">texto bem comprido de exemplo</span>')`, com `textOverflow` igual a `"ellipsis"`.
- `"cartão com o raio do card do clone"`: `probe('<div class="card">x</div>')` contra `[data-deal-id]` em `borderRadius`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm e2e visual-base -g "campo|chip|cartão"`
Expected: FAIL em campo (1440), chip (raio) e cartão (raio). Celular e reticências passam.

- [ ] **Step 3: Implementar**

- `.input`: a altura, o raio e a fonte medidos, com borda `var(--line)`. Hover `#cfc8ba`. O foco ganha borda `var(--accent)` e `box-shadow: 0 0 0 2px rgb(14 110 99 / 0.15)`, como o `inputClass`. O bloco `@media (max-width: 639px)` fica como está.
- `.chip` e `.chip--sm`: o raio medido. As cores dos tons `chip-*` ficam iguais (decisão 1).
- `.card`: o raio medido.

- [ ] **Step 4: Rodar e ver passar**

Run: `pnpm e2e visual-base`
Expected: todos passam (9).

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(web): campo, chip e cartão com os valores do clone"
```

### Task 3: Janelas (dialog e sheet)

**Files:**
- Modify: `apps/web/src/styles/app.css:562-610` (`.dialog-frame`, `.dialog`, `.dialog--wide`, `.dialog-close`), `:2523-2537` (`.sheet`)
- Test: `apps/web/e2e/visual-base.spec.ts`

- [ ] **Step 1: Escrever os testes (falhando)**

- `"janela igual à janela do clone"`: a 1440px, `probe('<div class="dialog">x</div>')` contra `ref('[class*="md:shadow-2xl"]')` em `borderRadius`, `boxShadow`, `backgroundColor` e `borderTopWidth`.
- `"janela ocupa a tela no celular e rola"`: a 390px, a sonda `.dialog-frame > .dialog` tem `width` `"390px"`, `borderRadius` `"0px"`, `overflowY` `"auto"` e `maxHeight` `"844px"`.
- `"painel lateral com fundo branco"`: `probe('<div class="sheet">x</div>')` com `backgroundColor` `"rgb(255, 255, 255)"`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm e2e visual-base -g "janela|painel"`
Expected: FAIL nos três.

- [ ] **Step 3: Implementar**

- `.dialog`: sem borda, com o `box-shadow` e o raio medidos. O padding de 20px e o `gap` ficam.
- `@media (max-width: 767px)`:
  - `.dialog-frame { padding: 0 }`;
  - `.dialog`, `.dialog--wide { width: 100%; height: 100dvh; max-height: 100dvh; border-radius: 0 }`.
- `.sheet`: fundo `var(--surface)` e a sombra medida da janela.
- O overlay e as transições não mudam.

- [ ] **Step 4: Rodar e ver passar**

Run: `pnpm e2e visual-base` e depois `pnpm e2e agenda contatos`. Esses dois specs abrem janelas.
Expected: todos passam.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(web): janelas brancas do clone, em tela cheia no celular"
```

### Task 4: Títulos sem Fraunces

**Files:**
- Modify: `apps/web/src/index.css:7-8` (tirar os 2 imports da Fraunces) e `:55` (`--font-title`)
- Modify: os comentários em `components/page-header.tsx:4`, `components/config/parts.tsx:5` e `components/painel/widget.tsx:6` ("título em Fraunces" vira "título em IBM Plex Sans")
- Modify: `apps/web/package.json` (`pnpm -C apps/web remove @fontsource/fraunces`)
- Test: `apps/web/e2e/visual-base.spec.ts`

- [ ] **Step 1: Escrever o teste (falhando)**

`"títulos usam a mesma fonte do corpo"`: para `.page-title`, `.section-title`, `.brand-name` e `.serif`, o `fontFamily` da sonda é igual ao `getComputedStyle(document.body).fontFamily`, e `.page-title` tem `fontWeight` `"600"`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm e2e visual-base -g "títulos"`
Expected: FAIL com `"Fraunces", …` contra `"IBM Plex Sans", …`.

- [ ] **Step 3: Implementar**

- `--font-title: var(--font-text)`.
- `.page-title` e `.section-title` com `font-weight: 600`. Os tamanhos ficam.
- Tirar os imports e a dependência.
- Run: `grep -rn "Fraunces\|fraunces" apps/web/src apps/web/package.json`. Expected: nenhuma linha.

- [ ] **Step 4: Rodar e ver passar**

Run: `pnpm e2e visual-base`
Expected: todos passam.

- [ ] **Step 5: Commit**

```bash
git add -A apps/web pnpm-lock.yaml
git commit -m "feat(web): títulos na IBM Plex Sans, sem Fraunces"
```

### Task 5: Abas viram sublinhado (a pílula continua deslizando)

**Files:**
- Modify: `apps/web/src/styles/transitions.css:709-760` (`.t-tabs`, `.t-tab`, `.t-tabs-pill`)
- Modify: `apps/web/src/styles/app.css:481-503` (`.t-tabs`, `.t-tab`, `.t-tabs-pill`)
- Modify: `apps/web/src/index.css` (`--tabs-bar-bg`, `--tabs-pill-bg`, `--tabs-text-muted`, `--tabs-text-active`)
- Test: `apps/web/e2e/visual-base.spec.ts`

**Interfaces:**
- `SlidingTabs` (`components/ui/tabs.tsx`) continua escrevendo `width` e `transform` na `.t-tabs-pill`. Só o desenho dela muda.

- [ ] **Step 1: Escrever os testes (falhando)**

- `"aba ativa com o sublinhado do clone"`: na aba Conversas (`/caixa`, que usa `SlidingTabs`), o `backgroundColor` de `.t-tabs` é `"rgba(0, 0, 0, 0)"`. A `.t-tabs-pill` tem `height` `"2px"` e o `backgroundColor` igual ao `::after` da aba ativa do Funil. O `color` da `.t-tab[aria-selected=true]` é igual ao `color` da aba ativa do Funil.
- `"abas rolam no celular"`: a 390px, `.t-tabs` tem `overflowX` `"auto"`.
- `"sublinhado sem animação com movimento reduzido"`: com `page.emulateMedia({ reducedMotion: "reduce" })`, a `transitionDuration` da `.t-tabs-pill` é `"0s"`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm e2e visual-base -g "aba"`
Expected: FAIL no primeiro teste. Os outros dois passam.

- [ ] **Step 3: Implementar**

- `.t-tabs`:
  - fundo transparente, raio 0, padding 0 e gap 0;
  - `border-bottom: 1px solid var(--line-2)`.
- `.t-tab`:
  - a altura das abas do Funil, sem raio;
  - cor `var(--ink-2)`;
  - ativa e hover em `var(--ink)`;
  - a fonte e o peso medidos.
- `.t-tabs-pill`:
  - `top: auto`, `bottom: -1px`, `height: 2px`;
  - raio `9999px` e fundo `var(--accent)`;
  - a transição continua.
- Ajustar `--tabs-*` em `index.css` para esses valores.
- O `@media (pointer: coarse)` de área de toque fica.

- [ ] **Step 4: Rodar e ver passar**

Run: `pnpm e2e visual-base`, depois `pnpm e2e caixa agenda painel`, que usam `SlidingTabs`.
Expected: todos passam.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(web): abas com sublinhado deslizante do clone"
```

### Task 6: Barra inferior do celular branca

**Files:**
- Modify: `apps/web/src/styles/app.css:1066-1110` (`.bottom-nav`, `.bottom-link`)
- Modify: `apps/web/src/components/app-shell.tsx:286` (`"bottom-nav on-dark"` vira `"bottom-nav"`)
- Test: `apps/web/e2e/visual-base.spec.ts`

- [ ] **Step 1: Escrever os testes (falhando)**

- `"barra inferior com o fundo da barra de cima"`: a 390px em `/contatos`, o `backgroundColor` de `.bottom-nav` é igual ao de `header.app-topbar`. O `color` do `.bottom-link[aria-current=page]` é `"rgb(27, 42, 46)"` (`--ink`).
- `"foco visível na barra branca"`: dar `focus()` via teclado (Tab) num `.bottom-link`. O `outlineColor` não é `"rgb(255, 255, 255)"` e é igual a `"rgb(14, 110, 99)"` (`--accent`).

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm e2e visual-base -g "barra inferior|foco"`
Expected: FAIL nos dois.

- [ ] **Step 3: Implementar**

- `.bottom-nav`: fundo `#fff` e `border-top: 1px solid var(--line-2)`.
- `.bottom-link`:
  - cor `var(--ink-2)`;
  - ativa com cor `var(--ink)` e fundo `var(--line-2)`, como a aba ativa da barra de cima;
  - raio `9999px`.
- Tirar `on-dark` em `app-shell.tsx`.

- [ ] **Step 4: Rodar e ver passar**

Run: `pnpm e2e visual-base login`
Expected: todos passam.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(web): barra inferior do celular branca como a de cima"
```

### Task 7: Verificação completa e fotos de "depois"

**Files:**
- Modify: só os specs e2e que quebrarem por causa do visual. A regra continua sendo nunca afrouxar uma asserção de comportamento.

- [ ] **Step 1: Lint e typecheck**

Run: `cd /c/dev/nexo && pnpm lint && pnpm -C apps/web typecheck`
Expected: `Checked N files … No fixes applied` e o tsc sem saída.

- [ ] **Step 2: Unitários do web**

Run: `pnpm -C apps/web test`
Expected: 132 passed (ou mais), 0 failed.

- [ ] **Step 3: e2e completo**

Run: `cd apps/web && pnpm e2e > <scratchpad>/e2e-fase1.txt 2>&1; tail -30 <scratchpad>/e2e-fase1.txt`
Expected: todos passam. Se algum falhar por seletor visual, corrija o teste e registre o motivo no commit.

- [ ] **Step 4: Fotos de "depois"**

Run: `SHOTS=1 pnpm e2e screenshots`. Depois copie para `<scratchpad>/depois/`.
Expected: 46 imagens. Abra e compare lado a lado com `antes/` pelo menos estas telas: login, painel, caixa-conversa, contatos, agenda-novo e config-time, em desktop e celular. Anote qualquer peça que tenha ficado estranha.

- [ ] **Step 5: Commit e entrega ao Matheus**

```bash
git commit -am "test(web): ajustes de e2e para o visual do clone" # só se houve ajuste
```

Mostre ao Matheus as duplas antes/depois das 6 telas acima. A fase 2 só começa depois da aprovação dele (spec, seção 6).

---

## Decisões deste plano (para o Matheus conferir)

1. **Os valores vêm do clone rodando, não de número escrito à mão.** O teste mede o Funil e exige que as outras telas fiquem iguais. Se o Funil mudar um dia, o teste avisa.
2. **No celular, o campo continua com 44px de altura e fonte 16px.** O clone usa 40px e 14px, e com 14px o iPhone dá zoom na tela ao tocar no campo. Ruling: essa é a única diferença proposital em relação ao clone.
3. **As abas viram sublinhado nesta fase.** A spec previa que alguns seletores virassem pílulas de filtro (decisão 3). Isso é troca de marcação, então fica para a fase 2, tela por tela.
4. **Menus suspensos e avisos (toast) ficam como estão.** O clone não tem equivalente (decisão 1 da spec).
