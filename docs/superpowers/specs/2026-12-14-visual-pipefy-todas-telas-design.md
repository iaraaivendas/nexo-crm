# Visual do clone Pipefy em todas as telas do Nexo — desenho

Data: 14/12/2026 · Pedido de: Matheus · Estado: aguardando aprovação

## 1. Intenção

O Funil do Nexo ficou idêntico ao clone do Pipefy que o Matheus fez com a skill reanimate (ramo `feat/ui-pipefy`, commit `086c342`; porte no ramo `feat/funil-visual`, commit `a11d280`). O resto do CRM ainda tem o visual antigo. O Matheus quer que **todas as telas** deem aos clientes dele a mesma experiência: simples de entender, com cara de produto profissional, no computador e no celular.

## 2. Fonte única de referência

- A referência é **só o que a reanimate trouxe**: o código do clone em `C:\dev\nexo-pipefy` (ramo `feat/ui-pipefy`) e o que já foi portado para `apps/web/src/components/pipefy/`.
- O **mega prompt** (`docs/redesign/mega-prompt-interface.md`) **não é fonte** deste trabalho, por pedido do Matheus ("Não quero que misture o mega prompt com o que a skill reanimate trouxe"). Nada de "Meu mês", filtros novos, layout tipo WhatsApp Web, ordem de prioridade nem paleta própria vindos dele.
- A reanimate só capturou o Funil. Para as outras telas vale a **opção A** escolhida pelo Matheus: usar só os elementos que já vieram do clone, sem inventar elementos fora dele.

## 3. Objetivos, não objetivos e antiobjetivos

**Objetivos**
- Todas as telas autenticadas e as de entrada (login, nova senha) com o vocabulário visual do clone.
- Mesmo comportamento no computador e no celular que o clone já tem (janela em tela cheia no celular, barra inferior mantida).

**Não objetivos**
- Funções novas, regras de negócio novas, mudança de API ou de banco.
- Desenho próprio por tela além do que o clone oferece (opção B ficou para quando houver capturas novas).
- Mexer em WhatsApp/Evolution, n8n ou na Ana.

**Antiobjetivos (seria fracasso mesmo funcionando)**
- Perder qualquer função que a tela tem hoje.
- Criar um elemento visual que não existe no clone.
- Trazer qualquer ideia do mega prompt.
- Quebrar os testes existentes sem atualizá-los para a tela nova.

## 4. Vocabulário visual do clone (o que pode ser usado)

Extraído do código do clone; é o catálogo fechado deste trabalho.

| Peça | Como é no clone |
|---|---|
| Barra do topo | branca, 56 px, logo, navegação em pílulas (ativa com fundo `line-2`), ícones à direita, avatar com iniciais — já em `app-shell.tsx` |
| Cabeçalho da tela | tile 32 px com ícone em fundo `primary` 12 %, título sans semibold 18 px, ícone de info; linha de pílulas abaixo |
| Abas | texto 13 px médio com ícone, sublinhado `primary` de 2 px, borda inferior `line-2` |
| Busca | campo em pílula, 32 px, lupa à esquerda, placeholder "Procurar …" |
| Botão de filtro / pílula | pílula 32 px com borda `line`; ativa com borda e fundo `primary` claros |
| Botão principal | pílula `primary` (verde-petróleo) com texto branco; 40 px; no formulário, largura total |
| Botão flutuante | pílula `primary` fixa no canto inferior esquerdo, com sombra verde |
| Campo de formulário | rótulo 14 px médio acima ("* " nos obrigatórios), campo 40 px, raio 4 px, borda `line`, foco `primary` com anel |
| Chip / etiqueta | raio 4 px, 12 px, tons: neutro (`chip`), Ana, equipe, perigo; chip de fase na cor da fase |
| Campo rotulado (card) | ícone 16 px + rótulo miúdo MAIÚSCULO 10 px + valor 12 px |
| Card | branco, raio 4 px, sombra só no hover, sobre fundo `paper` |
| Janela (modal) | branca, raio 8 px, sombra forte, cabeçalho com borda inferior, X à direita; no celular ocupa a tela e ganha "Voltar" |
| Card aberto | janela larga em 3 colunas (dados e histórico · formulário · ações), seções com abas no celular |
| Lista (tabela) | cabeçalho miúdo, linhas com hover, mesma tipografia do card |
| Menus suspensos | caixa branca raio 8 px, sombra, itens 14 px com hover `paper` |
| Esqueleto | blocos `line-2` no lugar do conteúdo ao carregar |
| Tipografia | IBM Plex Sans em tudo; **sem a serifada (Fraunces)**, que o clone não usa |

## 5. Caminhos considerados

1. **Só trocar o estilo geral** (CSS das peças comuns: botão, campo, chip, cartão, janela, cabeçalho). Rápido e de baixo risco, mas a estrutura das telas continua a antiga; fica parecido, não igual.
2. **Remontar cada tela com as peças do clone.** Mais fiel, porém muito mais trabalho e mais risco por tela.
3. **Os dois em sequência — escolhido pelo Matheus em 14/12/2026.** Primeiro a troca geral de estilo (o CRM inteiro já muda numa entrega); depois a remontagem tela a tela só do que continuar diferente do clone.

## 6. Como fica (o que foi decidido)

### Fase 1 — troca geral de estilo (uma entrega)
- As peças comuns do CSS (`styles/app.css`: `.btn`, `.input`, `.field`, `.card`, `.chip*`, `.dialog*`, `.page-header`, títulos) e os componentes de `components/ui/` passam a ter os valores do clone (seção 4): botões em pílula, campos 40 px raio 4 px, chips raio 4 px, janelas no formato do clone, títulos sem serifa.
- Nenhuma marcação de tela muda nesta fase, exceto o necessário para um valor do clone funcionar.
- Saída: todas as telas com a cara do Funil; capturas de computador e celular de cada tela para o Matheus aprovar.

### Fase 2 — remontagem tela a tela (uma entrega por tela)
Ordem: **Conversas → Painel → Contatos → Agenda → Relatórios → Configurações → Superadmin → Login**. Em cada tela, só o que ainda difere do clone, usando as peças da seção 4:
- cabeçalho da tela no formato do cabeçalho do funil (tile, título, abas quando a tela já tem visões, busca e filtro em pílula à direita quando a tela já tem busca e filtro);
- formulários e janelas de criação no formato do "Criar novo card";
- painéis de detalhe (ficha do contato, painel lateral das Conversas) com campos rotulados e histórico no formato do card aberto;
- tabelas no formato da Lista do clone;
- o botão flutuante só onde a tela já tem uma ação principal de criar.

Cada tela: implementação, testes passando, capturas, aprovação do Matheus, e só então a próxima.

### Regras que valem para as duas fases
- Trabalho em ramo novo `feat/visual-pipefy-telas`, a partir de `feat/funil-visual`.
- Nada vai para o servidor sem o Matheus pedir. Push só quando ele pedir; merge é sempre dele.
- Textos em pt-BR com acentos; mantém os textos atuais das telas.
- Antes de dizer que terminou: lint, typecheck, testes unitários e e2e passando, com a saída mostrada.
- Quando um elemento da tela não tiver equivalente no clone, ele fica com o visual da fase 1 e isso é anotado no relatório da entrega (nada é inventado).

### Decisões de quem escreveu este documento (para o Matheus conferir)
1. **Peças sem equivalente no clone** (botão de excluir, botão secundário e fantasma, chips "ok", "aguardando" e "premium", cores de temperatura, aviso flutuante, chave liga/desliga, dica, gaveta, acordeão): mantêm **a cor e o significado** de hoje e só ganham a forma do clone (raio 4 px nos chips e campos, botões em pílula, fonte sans, alturas do clone). Assim nenhuma cor perde o sentido (vermelho continua erro, verde continua confirmado).
2. **Painel lateral das Conversas e ficha do contato não mudam de estrutura**: o painel continua lateral e a ficha continua uma página própria, com o mesmo endereço. Eles ganham por dentro os campos rotulados e o histórico no formato do card aberto. Motivo: virar janela mudaria a navegação, e o combinado foi manter as funções de cada tela.
3. **Animações atuais ficam** (são da tela de hoje, não invenção nova). Os seletores segmentados que já existem (por exemplo, o período do Painel) passam a usar a peça do clone mais próxima: **abas com sublinhado** quando trocam a visão da tela, **pílulas de filtro** quando filtram.
4. **Plano**: a fase 1 tem plano detalhado agora; cada tela da fase 2 ganha um plano curto próprio depois que a fase 1 for aprovada, porque o que "continua diferente" só se sabe olhando a fase 1 pronta. "Login" inclui todas as telas de entrada (entrar, código, nova senha, convite). Configurações é uma entrega só. O Funil fica de fora (já está pronto).
5. **Barra inferior do celular**: passa do fundo escuro para **branco, igual à barra do topo** (mesmas cores, item ativo em pílula), mantendo os mesmos itens. O botão flutuante continua acima dela, como já está no Funil.

## 7. Restrições
- Stack atual: React 19, TanStack Router/Query, Tailwind v4, lucide-react, Biome, Vitest, Playwright (modo mock na porta 5199).
- Máquina com 8 GB: testes um pacote por vez.
- Sem dependência nova.
- Os testes e2e que dependem de classes ou textos antigos são atualizados junto com a tela.

## 8. Deixado para quem implementa
- Nomes e organização dos componentes compartilhados (por exemplo, mover peças de `components/pipefy/parts.tsx` para um lugar comum).
- A ordem interna dos ajustes dentro da fase 1.
- Como remover o CSS antigo que ficar sem uso.
