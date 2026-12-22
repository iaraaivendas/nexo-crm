# Desempenho do Nexo — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O Nexo abre e responde rápido com a carteira de um cliente grande (5.000 cards, 1.000 conversas abertas), sem esconder nenhum registro da equipe.

**Architecture:** O Funil deixa de baixar e desenhar todos os cards: a API devolve um quadro com os totais de cada fase e só os primeiros cards, e cada coluna pede mais conforme a pessoa rola. A Caixa ganha o mesmo "mostrar mais". As atualizações em tempo real passam por uma fila que junta eventos repetidos. Um medidor no repositório confere as metas.

**Tech Stack:** React 19, TanStack Query 5, Vite 8, Fastify 5, Drizzle, Postgres 16, Vitest, Playwright. Nenhuma dependência nova.

**Spec:** este documento, seções "O que foi medido" e "Metas". O pedido do Matheus é de 18/12/2026: "O sistema da Nexo está extremamente lento e pesado, precisamos melhorar isso". O requisito "funil sem limite prático de cards para clientes grandes" é anterior.

## O que foi medido (18/12/2026, notebook do Matheus)

| O quê | Resultado |
|---|---|
| Notebook (i3-1005G1, 8 GB) | CPU entre 97% e 100%, 0,7 GB livres. Renderização de vídeo de outra sessão em andamento. Os processos do Nexo estavam com 6 a 19 MB em memória física, o que indica que o Windows os mandou para o disco |
| Login, modo de desenvolvimento → versão final | 2,9 s → 0,4 s na primeira abertura; 83 → 13 arquivos |
| API na sessão do Matheus | telas entre 3 e 170 ms; login 1,2 s; link de senha 4,4 s |
| Funil com 124 cards (versão final) | 1,0 s; 5.767 elementos; maior travada 56 ms |
| Funil com 1.000 cards | 2,4 s; 44.540 elementos; maior travada 328 ms |
| Funil com 2.000 cards | 3,2 s; 88.852 elementos; maior travada 504 ms; travada ao digitar na busca 213 ms |
| `GET /api/org/deals` com 2.000 cards | 1.295 KB; mediana 402 ms |
| `GET /api/org/deals` com 5.000 cards no banco | **só 2.000 voltam; 3.000 somem sem aviso** e os totais das fases ficam errados |
| `GET /api/org/conversations` | `LIST_LIMIT = 200`, sem "mostrar mais": a 201ª conversa aberta só aparece pela busca (lido no código) |
| Tempo real | cada evento refaz listas inteiras, sem juntar eventos seguidos (lido no código, não cronometrado) |

As medições de tela usaram dados fictícios do modo mock, que soma 150 a 350 ms por pedido. A da API usou o banco de testes.

**Causas, em ordem de peso para o que o Matheus sentiu:**
1. Notebook sem memória nem processador livres.
2. Tela aberta em modo de desenvolvimento.
3. O código ainda não pesa com a carteira atual dele, que está vazia. Vai pesar com clientes grandes, e por isso entram as Tasks 2 a 6.

**Medido e deixado de fora, porque o ganho é pequeno:**
- Arquivo principal (169 kB comprimidos): quase tudo é React e roteador. Só o `zod` poderia sair, cerca de 15% do código antes de comprimir.
- Fontes: são 36 arquivos, mas o navegador só baixa os do alfabeto usado.
- Atalho `localhost` do Vite: 10 a 26 ms por pedido.
- Servidor web: o Caddy já comprime e guarda em cache os arquivos com hash.

## Metas

| Meta | Hoje | Alvo |
|---|---|---|
| Elementos na tela do Funil, 2.000 cards | 88.852 | até 9.000 |
| Funil pronto, 2.000 cards, versão final | 3,2 s | até 1,5 s |
| Maior travada ao abrir o Funil | 504 ms | até 200 ms |
| Maior travada ao digitar na busca | 213 ms | até 100 ms |
| Resposta do quadro, 5.000 cards | 1.297 KB / 401 ms | até 200 KB / 150 ms |
| Cards contados com 5.000 no banco | 2.000 | 5.000 |
| Recargas da lista com 20 mensagens em 1 s | 20 | até 2 |

Contagem de elementos, tamanho e número de recargas reprovam o teste. Os tempos são só impressos, porque variam com a carga da máquina, e entram no relatório final.

## Global Constraints

- Ramo `feat/desempenho`, criado a partir de `feat/uazapi-fase1`. `git push`, PR e merge só quando o Matheus pedir. Merge é sempre do Matheus.
- Nenhuma dependência nova.
- "Migrations são SÓ aditivas." Este plano não prevê migration.
- "Nunca ler nem editar `.env`. Variável nova → adicionar ao `.env.example`."
- "Nunca enviar WhatsApp para número que não seja o do Matheus em testes."
- Interface em pt-BR com todos os acentos. "Nenhum preço aparece no produto."
- O visual do quadro continua igual ao do Pipefy. Mudam só os itens de "Textos novos".
- Dados de teste sempre fictícios.
- Antes de dar por pronto: `pnpm lint`, `pnpm typecheck` e `pnpm test` passando, com a saída mostrada.
- Commits convencionais terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

**Textos novos (aguardam o ok do Matheus):**
- Fim da coluna e fim de cada fase na Lista: `Mostrar mais cards`
- Coluna que chegou a 500 cards: `Mostrando 500 de {N} cards. Use a busca para achar os outros.`
- Fim da lista da Caixa: `Mostrar mais conversas`

## Review Focus

1. Card que muda de fase enquanto a coluna está carregando mais: aparece uma vez só, na fase nova. → Task 5
2. Link direto (`?card=`) para um card que não está entre os primeiros da coluna: o card abre mesmo assim. → Task 5
3. Soma e quantidade da fase com filtro ou busca ativos: refletem todos os cards filtrados, não só os carregados. → Task 4
4. Rajada de eventos que não para (equipe movimentada): a lista continua atualizando a cada segundo, em vez de esperar o silêncio. → Task 3
5. Vencimento escrito pela Ana em formato inesperado: o quadro responde 200 e o card não conta como atrasado. → Task 4

## Ordem e dependências

Task 1 → Task 2 → Task 5. Task 4 → Task 5. Tasks 3 e 6 são independentes. A Task 7 fecha.

---

### Task 1: Versão final para testar no computador e medidor de desempenho

**Files:**
- Modify: `apps/web/vite.config.ts`, `apps/web/package.json`, `.gitignore`, `apps/web/src/mocks/state.ts`
- Create: `apps/web/src/mocks/volume.ts`, `apps/web/src/mocks/volume.test.ts`, `apps/web/playwright.perf.config.ts`, `apps/web/e2e-perf/funil.spec.ts`, `apps/api/test/desempenho.test.ts`

**Interfaces:**
- Produces:
  - `pnpm --filter @nexo/web local`: gera a versão final e a serve em `http://localhost:5173`, com o mesmo desvio de `/api` e `/ws` para a API.
  - `pnpm --filter @nexo/web perf`: roda `e2e-perf/`.
  - `aumentarCards(db: Db, total: number): void` em `volume.ts`; chave `nexoMockVolume` em `LS`.

- [ ] **Step 1: teste de `aumentarCards`**

```ts
it("completa até o total com ids únicos e sem mexer nos originais", () => {
  const db = createDb(Date.now(), "premium", "connected");
  const antes = db.deals.map((d) => d.id);
  aumentarCards(db, 2000);
  expect(db.deals).toHaveLength(2000);
  expect(new Set(db.deals.map((d) => d.id)).size).toBe(2000);
  expect(db.deals.slice(0, antes.length).map((d) => d.id)).toEqual(antes);
});
it("não faz nada quando o total é menor que o que já existe", () => {
  const db = createDb(Date.now(), "premium", "connected");
  const n = db.deals.length;
  aumentarCards(db, 1);
  expect(db.deals).toHaveLength(n);
});
```

- [ ] **Step 2:** `pnpm --filter @nexo/web exec vitest run src/mocks/volume.test.ts` → FAIL, `aumentarCards` não existe.
- [ ] **Step 3:** implementar `aumentarCards` (repete os cards do seed em rodízio) e chamá-la em `getDb()` quando `nexoMockVolume` for um número. Rodar de novo → PASS.
- [ ] **Step 4:** em `vite.config.ts`, passar `disable: mode === "teste"` ao `VitePWA`. Sem isso, o modo instalável ficaria gravado no navegador em `localhost:5173` e mostraria uma versão velha quando o modo de desenvolvimento voltasse.
- [ ] **Step 5:** scripts em `apps/web/package.json`, com `dist-local` e `dist-perf` no `.gitignore`:

```json
"local": "vite build --mode teste --outDir dist-local && vite preview --mode teste --outDir dist-local --port 5173 --strictPort",
"perf": "playwright test -c playwright.perf.config.ts"
```

- [ ] **Step 6:** `playwright.perf.config.ts` com `testDir: "./e2e-perf"`, `workers: 1`, porta 5198 e `webServer` que gera a versão final com `VITE_MOCKS=1` em `dist-perf` e a serve com `vite preview`.
- [ ] **Step 7:** `e2e-perf/funil.spec.ts` grava `nexoMockVolume`, entra, abre `/funil` com 124 e com 2.000 cards e imprime tempo até estabilizar, elementos, maior tarefa longa ao abrir e ao digitar "ana". Nesta task só verifica que o quadro abriu.
- [ ] **Step 8:** `apps/api/test/desempenho.test.ts` semeia 5.000 contatos e cards em lotes de 500 e imprime KB e mediana de 6 chamadas a `GET /api/org/deals?pipelineId=`. Nesta task só verifica HTTP 200.
- [ ] **Step 9:** rodar `pnpm --filter @nexo/web perf` e `pnpm --filter @nexo/api exec vitest run test/desempenho.test.ts`. Esperado: passam, com números na ordem dos de "O que foi medido". Guardar a saída como "antes".
- [ ] **Step 10:** commit `test: medidor de desempenho e versão final para testar no computador`.

### Task 2: Funil e Lista desenham os cards em partes

**Files:**
- Create: `apps/web/src/components/pipefy/show-more.tsx`, `apps/web/src/components/pipefy/board.test.tsx`
- Modify: `apps/web/src/components/pipefy/board.tsx`, `deal-card.tsx`, `list-view.tsx`, `apps/web/src/routes/_app/funil.tsx`, `apps/web/e2e-perf/funil.spec.ts`

**Interfaces:**
- Produces:
  - `ShowMore({ onMore, label }: { onMore: () => void; label: string })`: botão que também dispara sozinho quando entra na área visível (`IntersectionObserver`, `rootMargin: "400px"`). Sem `IntersectionObserver`, funciona só no clique.
  - `DealCard` em `memo`, com `onOpen(id: string)`, `onDragStart(id: string)` e `onDragEnd()` estáveis.
  - `CARD_PAGE = 20` exportado de `board.tsx`.

- [ ] **Step 1: testes** (`board.test.tsx`, uma fase com 50 cards de `test-fixtures.ts`)

```tsx
it("desenha 20 cards e mostra o total da fase inteira", () => {
  const { container } = render(<Board {...props} deals={cinquenta} />);
  expect(container.querySelectorAll("[data-deal-id]")).toHaveLength(20);
  expect(within(screen.getByRole("region", { name: "Fase Novo" })).getByText("50")).toBeVisible();
});
it("Mostrar mais cards acrescenta 20", async () => {
  const { container } = render(<Board {...props} deals={cinquenta} />);
  await userEvent.click(screen.getByRole("button", { name: "Mostrar mais cards" }));
  expect(container.querySelectorAll("[data-deal-id]")).toHaveLength(40);
});
it("não mostra o botão quando todos os cards já estão na tela", () => {
  render(<Board {...props} deals={cinquenta.slice(0, 20)} />);
  expect(screen.queryByRole("button", { name: "Mostrar mais cards" })).toBeNull();
});
```

- [ ] **Step 2:** `pnpm --filter @nexo/web exec vitest run src/components/pipefy/board.test.tsx` → FAIL, 50 cards desenhados.
- [ ] **Step 3:** implementar. A Lista usa o mesmo `ShowMore`, com 100 linhas por vez. Em `funil.tsx`, `views`, `visible` e `onOpen` passam por `useMemo`/`useCallback`, para que abrir um card ou digitar não redesenhe o quadro.
- [ ] **Step 4:** rodar de novo → PASS.
- [ ] **Step 5:** em `e2e-perf/funil.spec.ts`, acrescentar `expect(elementos).toBeLessThanOrEqual(9000)` para 2.000 cards.
- [ ] **Step 6:** `pnpm --filter @nexo/web perf` → PASS. `pnpm --filter @nexo/web exec playwright test funil` → PASS (arrastar, busca, filtro, 360 px).
- [ ] **Step 7:** commit `perf(web): funil desenha os cards em partes`.

### Task 3: Tempo real junta eventos seguidos

**Files:**
- Create: `apps/web/src/lib/invalidation-queue.ts`, `apps/web/src/lib/invalidation-queue.test.ts`
- Modify: `apps/web/src/lib/realtime.ts`

**Interfaces:**
- Produces: `createInvalidationQueue(run: (key: QueryKey) => void, windowMs = 1000): { push(key: QueryKey): void; dispose(): void }`. O primeiro evento de cada chave roda na hora; os seguintes, dentro da janela, viram uma única recarga no fim dela.

- [ ] **Step 1: testes** (com `vi.useFakeTimers()`)

```ts
it("20 eventos em 1 s viram 2 recargas", () => {
  const run = vi.fn();
  const q = createInvalidationQueue(run, 1000);
  for (let i = 0; i < 20; i++) { q.push(["conversations"]); vi.advanceTimersByTime(50); }
  vi.advanceTimersByTime(1000);
  expect(run).toHaveBeenCalledTimes(2);
});
it("rajada que não para continua recarregando a cada janela", () => {
  const run = vi.fn();
  const q = createInvalidationQueue(run, 1000);
  for (let i = 0; i < 100; i++) { q.push(["deals"]); vi.advanceTimersByTime(50); }
  expect(run.mock.calls.length).toBeGreaterThanOrEqual(5);
  expect(run.mock.calls.length).toBeLessThanOrEqual(6);
});
it("chaves diferentes não esperam uma pela outra", () => {
  const run = vi.fn();
  const q = createInvalidationQueue(run, 1000);
  q.push(["messages", "a"]);
  q.push(["messages", "b"]);
  expect(run).toHaveBeenCalledTimes(2);
});
it("dispose cancela o que estava na fila", () => {
  const run = vi.fn();
  const q = createInvalidationQueue(run, 1000);
  q.push(["deals"]); q.push(["deals"]); q.dispose();
  vi.advanceTimersByTime(5000);
  expect(run).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2:** `pnpm --filter @nexo/web exec vitest run src/lib/invalidation-queue.test.ts` → FAIL, módulo não existe.
- [ ] **Step 3:** implementar e trocar, em `useRealtimeInvalidation`, cada `qc.invalidateQueries` de evento por `queue.push`. A ressincronização (`onResync`) continua direta e o som não muda.
- [ ] **Step 4:** rodar de novo → PASS. `pnpm --filter @nexo/web exec playwright test caixa` → PASS.
- [ ] **Step 5:** commit `perf(web): tempo real junta eventos seguidos`.

### Task 4: API do quadro, com totais certos e sem teto de 2.000

**Files:**
- Create: `apps/api/src/deals/board.ts`, `apps/api/test/deal-board.test.ts`
- Modify: `apps/api/src/routes/org/deals.ts`, `apps/api/test/desempenho.test.ts`, `apps/web/src/mocks/CONTRATOS.md`

**Interfaces:**
- Consumes: `presentDeals(tx, rows)` de `apps/api/src/deals/present.ts`; as condições de `listQuery`, extraídas para `dealConditions(query, userId): SQL | undefined` e usadas pelas duas rotas.
- Produces: `GET /api/org/deals/board?pipelineId=<uuid>&stageId&assignedTo&tag&from&to&q&limits=<stageId>:60,<stageId>:140` →

```ts
interface DealBoard { stages: DealBoardStage[]; tags: string[] }
interface DealBoardStage {
  stageId: string;
  count: number;      // todos os cards filtrados da fase
  sum: number;        // soma de value de todos eles
  lateCount: number;  // fields.vencimento anterior a agora
  deals: Deal[];      // os primeiros `limit` (padrão 20; acima de 500 → 422)
}
```

  `stages` segue a ordem do funil e inclui fases vazias. `tags` traz as etiquetas do funil sem aplicar busca, responsável nem etiqueta. Ordem dos cards: a mesma de `GET /api/org/deals`.

- [ ] **Step 1: testes** (`deal-board.test.ts`, semente no padrão de `deal-permissions.test.ts`)

```ts
it("conta e soma todos os cards da fase e devolve só os primeiros 20", async () => {
  // 45 cards de R$ 10 na primeira fase
  const [fase] = (await board()).stages;
  expect(fase).toMatchObject({ count: 45, sum: 450 });
  expect(fase.deals).toHaveLength(20);
});
it("limits aumenta só a fase pedida e recusa acima de 500", async () => {
  // 45 cards em cada uma das duas primeiras fases
  const { stages } = await board(`limits=${fase1}:60`);
  expect(stages.slice(0, 2).map((s) => s.deals.length)).toEqual([45, 20]);
  expect((await get(`limits=${fase1}:9999`)).statusCode).toBe(422);
});
it("busca muda quantidade e soma, não só os cards carregados", async () => {
  // 25 dos 45 contatos da primeira fase se chamam "Marina …"
  expect((await board("q=marina")).stages[0]).toMatchObject({ count: 25, sum: 250 });
});
it("fase sem card aparece zerada", async () => {
  expect((await board()).stages.at(-1)).toMatchObject({ count: 0, sum: 0, lateCount: 0, deals: [] });
});
it("vencimento em formato inesperado não derruba o quadro nem conta como atrasado", async () => {
  await setFields(card, { vencimento: "amanhã" });
  expect((await board()).stages[0].lateCount).toBe(0);
});
it("funil de outra organização responde 404", async () => {
  expect((await get("", funilDeOutraOrg)).statusCode).toBe(404);
});
it("sem pipelineId responde 422", async () => {
  expect((await ctx.app.inject({ url: "/api/org/deals/board", headers })).statusCode).toBe(422);
});
```

- [ ] **Step 2:** `pnpm --filter @nexo/api exec vitest run test/deal-board.test.ts` → FAIL, 404.
- [ ] **Step 3:** implementar `dealBoard(tx, query, userId): Promise<DealBoard>` em `board.ts`. Totais por `group by stage_id`. Primeiros cards por `row_number() over (partition by stage_id order by coalesce(last_message_at, created_at) desc, id desc)`. `lateCount` é calculado em JavaScript com a mesma regra da tela (`new Date(v).getTime() < Date.now()`), porque o campo é texto livre. Funil que não é da organização → `NotFound()`.
- [ ] **Step 4:** rodar de novo → PASS.
- [ ] **Step 5:** em `desempenho.test.ts`, medir o quadro com 5.000 cards: soma dos `count` igual a 5.000 e resposta de até 200 KB. Imprimir a mediana. Se passar de 150 ms, rodar `EXPLAIN ANALYZE` e registrar o plano de consulta antes de propor um índice.
- [ ] **Step 6:** documentar a rota em `CONTRATOS.md`. `GET /api/org/deals` continua como está, porque testes e e2e a usam.
- [ ] **Step 7:** commit `feat(api): quadro do funil com totais por fase e cards em partes`.

### Task 5: Funil usa o quadro novo

**Files:**
- Create: `apps/web/src/features/deals/board.ts`, `apps/web/src/features/deals/board.test.ts`
- Modify: `apps/web/src/features/deals/api.ts`, `types.ts`, `apps/web/src/routes/_app/funil.tsx`, `apps/web/src/components/pipefy/board.tsx`, `list-view.tsx`, `funil-state.ts`, `funil.test.ts`, `apps/web/src/mocks/router.ts`, `apps/web/e2e/funil.spec.ts`

**Interfaces:**
- Consumes: `DealBoard` e a rota da Task 4; `ShowMore` e `CARD_PAGE` da Task 2; `useDeal(id)`, que já existe.
- Produces:
  - `useDealBoard(filters: DealFilters | null, limits: Record<string, number>)`, chave `["deals", "board", filters, limits]`, com `placeholderData` mantendo o quadro anterior.
  - `moveInBoard(board: DealBoard, dealId: string, toStageId: string, nowIso: string): DealBoard`
  - `nextLimit(current: number): number`: 20 → 60 → 140 → 300 → 500.

- [ ] **Step 1: testes** (`board.test.ts`; `quadro` tem `s1` com `d1` de R$ 300 e `d2` sem valor, e `s2` com `d3` sem valor)

```ts
it("move o card uma vez só e acerta quantidade e soma das duas fases", () => {
  const b = moveInBoard(quadro, "d1", "s2", "2026-12-18T12:00:00.000Z");
  expect(b.stages[0]).toMatchObject({ count: 1, sum: 0 });
  expect(b.stages[1]).toMatchObject({ count: 2, sum: 300 });
  expect(b.stages.flatMap((s) => s.deals).filter((d) => d.id === "d1")).toHaveLength(1);
});
it("card que não está carregado deixa o quadro como está", () => {
  expect(moveInBoard(quadro, "x", "s2", agora)).toBe(quadro);
});
it("limite cresce até 500", () => {
  expect([20, 60, 140, 300, 500].map(nextLimit)).toEqual([60, 140, 300, 500, 500]);
});
```

- [ ] **Step 2:** `pnpm --filter @nexo/web exec vitest run src/features/deals/board.test.ts` → FAIL.
- [ ] **Step 3:** implementar e ligar a tela:
  - Busca, responsável e etiqueta vão para a API. `filterDeals` sai junto com seus testes. `columnTotals` sai, porque o cabeçalho usa `count` e `sum` do quadro.
  - O alarme da coluna usa o maior valor entre `lateCount` e os atrasados já carregados, para continuar certo enquanto o relógio anda.
  - O card aberto vem do quadro ou, se não estiver carregado, de `useDeal(search.card)`.
  - `limits` volta ao início quando muda o funil ou algum filtro.
  - Na Lista, cada fase termina com o próprio "Mostrar mais cards".
  - Coluna com 500 cards mostrados e mais no total: exibir o texto de limite.
- [ ] **Step 4:** rota `board` no `router.ts` dos mocks, com o mesmo formato.
- [ ] **Step 5:** e2e novos em `funil.spec.ts`: abrir `/funil?card=<id>` de um card fora dos 20 primeiros mostra o card; arrastar um card depois de "Mostrar mais cards" grava a fase e ele aparece uma vez só.
- [ ] **Step 6:** `pnpm --filter @nexo/web exec playwright test funil relatorios painel` → PASS. `pnpm --filter @nexo/web perf` → PASS, com tempos dentro das metas num notebook sem renderização de vídeo.
- [ ] **Step 7:** commit `feat(web): funil sem teto de cards, carregado por fase`.

### Task 6: Caixa mostra todas as conversas, em partes

**Files:**
- Modify: `apps/api/src/inbox/conversations.ts`, `apps/api/src/routes/org/conversations.ts`, `apps/web/src/features/conversations/api.ts`, `apps/web/src/components/caixa/conversation-list.tsx`, `apps/web/src/routes/_app/caixa.tsx`, `apps/web/src/mocks/router.ts`, `apps/web/src/mocks/CONTRATOS.md`
- Test: `apps/api/test/inbox.test.ts`, `apps/web/e2e/caixa.spec.ts`

**Interfaces:**
- Consumes: `ShowMore` da Task 2.
- Produces: `GET /api/org/conversations?filter&q&limit` com `limit` inteiro de 1 a 2000 e padrão 50. A resposta continua sendo `ConversationSummary[]`. `useConversations(filter, q, limit)`. A tela oferece mais quando a lista volta com exatamente `limit` itens e soma 50 por vez.

- [ ] **Step 1: testes** em `inbox.test.ts`: com 60 conversas abertas, sem `limit` voltam 50; com `limit=100` voltam 60; `limit=0` e `limit=5000` respondem 422. Em `caixa.spec.ts`: rolar até o fim mostra a conversa mais antiga.
- [ ] **Step 2:** `pnpm --filter @nexo/api exec vitest run test/inbox.test.ts` → FAIL, voltam 60 sem `limit`.
- [ ] **Step 3:** implementar. Trocar de aba ou de busca volta o limite para 50. A conversa aberta continua aberta mesmo fora das 50 primeiras, porque tem consulta própria.
- [ ] **Step 4:** rodar de novo → PASS, e `playwright test caixa` → PASS.
- [ ] **Step 5:** commit `feat: caixa mostra todas as conversas, em partes`.

### Task 7: Conferência final e porta de lançamento

**Files:**
- Modify: este plano (tabela "Metas", coluna nova "Depois")

- [ ] **Step 1:** fechar a renderização de vídeo, rodar `pnpm --filter @nexo/web perf` e `desempenho.test.ts` e preencher a coluna "Depois". Meta não atingida fica escrita como não atingida.
- [ ] **Step 2:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm --filter @nexo/web e2e`, com a saída mostrada.
- [ ] **Step 3:** revisão do ramo inteiro com o agente `forja:revisor` e, por causa da rota nova, `forja:seguranca` (isolamento entre organizações). Nenhum achado crítico em aberto.
- [ ] **Step 4:** commit `docs: resultado do plano de desempenho`.
- [ ] **Step 5 (só com o ok do Matheus na hora): lista do `forja:ship` para publicar**
  - Antes: ramo limpo; testes, build e segurança conferidos; nenhum segredo no código; variáveis do `.env.example` configuradas no servidor; `APP_ENCRYPTION_KEY` vazia tratada em `apps/api/src/config.ts` (hoje derruba a API); páginas de erro sem detalhe técnico.
  - Publicar: ambiente de teste primeiro, depois produção, com a versão anterior guardada para voltar.
  - Depois: testar login, Caixa, Funil e envio pelo endereço publicado; repetir as medições de lá; olhar os registros nos primeiros minutos; marcar a versão.
  - Acompanhar: ligar o aviso de lentidão do Sentry (`docs/superpowers/specs/2026-12-17-sentry-resend-requisitos.md`).
