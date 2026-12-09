# Mega prompt — redesenho da interface do Nexo

> Para quem executa: agentes de design e de implementação (designer-ui, testador, revisor), com as skills `frontend-design:frontend-design`, `design:ux-copy`, `transitions-dev` e `reanimate`.
> Quem aprova: Matheus. Nada é construído antes da aprovação dele.
> Estado: rascunho para aprovação, 09/12/2026.

---

## 1. Missão

Refazer a interface do Nexo CRM (`apps/web`) para ela ter **cara de produto profissional**, e não de modelo genérico. Ela deve ficar **simples de entender na primeira vez** e **funcionar igual no computador e no celular**.

O Nexo centraliza a operação comercial de clínicas de estética: conversas do WhatsApp, funil de vendas, agenda e números do mês. Quem passa o dia nele é a **recepcionista**, que alterna entre o computador e o WhatsApp no celular. Ela precisa de **praticidade**: achar a conversa, responder, mover o lead e marcar a avaliação, com poucos cliques e sem se perder.

A sensação pedida é **elegante e profissional**. A referência é o **Pipefy**: simples de entender, visual muito profissional, organizado e rápido de responder.

## 2. Ordem de prioridade (não inverter)

1. **Conversas** (`/caixa`, `/caixa/$id`)
2. **Funil** (`/funil`)
3. **Painel** (`/`)
4. O resto (Contatos, Agenda, Relatórios, Configurações) herda o novo sistema visual. Não há redesenho próprio nesta rodada.

Cada tela é uma entrega separada: desenho, implementação, testes, aprovação do Matheus, e só então a próxima.

## 3. O que copiar do Pipefy (análise da gravação de 09/12)

Copiar a **estrutura e o comportamento**, não a marca. O Nexo mantém nome, logo e paleta próprios. Nenhum dado da gravação entra no produto, nem nos mocks: ela mostra clientes reais de outra empresa.

### 3.1 Estrutura geral
- **Fundo claro e limpo, muito espaço em branco.** Bordas finas cinza-claras separam as áreas, sem sombras pesadas. A sombra só aparece no que flutua: modal, menu e botão flutuante.
- **Barra superior em duas linhas** dentro do contexto (no Pipefy, o "pipe"):
  - linha 1: ícone colorido + nome do funil + ⓘ, e à direita as ações (compartilhar, gerenciar);
  - linha 2: abas de visão (Kanban, Lista, Relatórios, Calendário…) com **sublinhado na aba ativa**, e à direita a busca "Procurar cards" + o ícone de filtro.
- **Pílulas de seção** ("Pipe", "Agentes de IA", "Automações"), com a ativa preenchida em cinza escuro.
- **Botão flutuante principal** no canto inferior esquerdo: pílula azul "+ Criar novo card". No canto inferior direito fica a ajuda, "Suporte".
- **Carregamento com esqueleto:** colunas e cartões aparecem como blocos cinza pulsando e depois mostram o conteúdo. Nunca há tela branca nem spinner solto.

### 3.2 Quadro (Kanban)
- **Cada coluna (etapa) tem uma cor própria**, mostrada como **faixa fina no topo da coluna**. O cabeçalho traz o nome da etapa, a **contagem** de cartões e um **selo de alerta** com quantos estão atrasados (ícone + número em vermelho).
- Colunas de largura fixa (~280 px), com **rolagem horizontal** e barra visível. O "+" para criar cartão fica no topo da primeira coluna.
- **Cartão:**
  - etiquetas coloridas no topo ("Restrição", "Em andamento", "Aprovado");
  - **nome em negrito**;
  - lista de campos, cada um com ícone pequeno + **rótulo em caixa-alta miúdo** (ID, FONTE, TELEFONE, RESPONSÁVEL, DATA DE ENTRADA) e o valor embaixo;
  - responsável como chip;
  - selo de estado ("Expirado", em vermelho);
  - **vencimento como chip** ("Venc. 2 dez", vermelho se passou) + tempo relativo ("há 7 dias");
  - rodapé com contadores (💬 comentários, 📎 anexos, ☑ checklist 0/1).
- Os cartões da **etapa final (ganho)** aparecem esmaecidos. Estão concluídos e não disputam atenção.

### 3.3 Cartão aberto (o ponto forte do Pipefy)
Abre como **painel grande sobre o quadro**, em 3 colunas:
1. **Esquerda, o contato:**
   - nome grande;
   - ações rápidas em linha (Adicionar responsável, Vencimento, Adicionar etiquetas);
   - **chips de seção** (Dados, Atividades, Anexos, Checklists, Comentários com contagem);
   - os campos do contato em lista de leitura, com ícone, rótulo e valor.
2. **Centro, a etapa atual:** chip "Etapa atual: X" e o que precisa ser preenchido ou feito nessa etapa.
3. **Direita, "Mover para etapa":**
   - as **etapas seguintes como botões coloridos** (na cor da etapa) com seta →;
   - as anteriores como botões contornados com ←.

   **Mover um lead é um clique**, sem arrastar e sem menu.
- O fechamento (✕) e o menu (⋮) ficam no canto superior direito.

### 3.4 Início e modais
- Saudação com nome e **atalhos grandes com ícone colorido** (Meu trabalho, Ajuda, Estatísticas).
- **Caixa de comando da IA** com borda em degradê roxo/azul: "Deixe a IA…". No Nexo, o roxo é **a cor da IA (Ana)**, e só ela usa essa cor.
- **Modal de escolha** com navegação à esquerda (Destaques, Mais populares, categorias) e grade de cartões ilustrados à direita. Passar o mouse mostra os detalhes (no Pipefy, a lista de agentes).

### 3.5 Movimento observado
- Abrir o cartão: o esqueleto aparece primeiro e o conteúdo surge por cima (cross-fade). O modal aparece com o fundo desfocado.
- Passar o mouse no cartão: a borda escurece levemente e o ícone de ação (⧉) aparece no canto.
- A rolagem horizontal do quadro é suave e as colunas não "pulam".

## 4. O que é do Nexo e não vem do Pipefy

- **Identidade:** a paleta própria do Nexo continua. O verde-petróleo é a cor principal da marca (botões primários, item ativo), o roxo/azul fica para a IA e o vermelho, para atraso e erro. Cada etapa do funil ganha sua cor numa paleta de 8 tons suaves que passam no contraste AA.
- **Tipografia:** uma família sem serifa legível para a interface (números tabulares nos indicadores). A serifada atual pode ficar **só** nos títulos de página, se o designer achar que ela dá a elegância pedida. Decisão do designer, justificada.
- **Conversas não existem no Pipefy.** A referência dessa tela é o **WhatsApp Web**, que a recepcionista já conhece: lista à esquerda, conversa no centro e o painel do contato à direita, no formato do "cartão aberto" do Pipefy (seção 3.3).

## 5. Tela a tela

### 5.1 Conversas — prioridade 1
**Objetivo:** a recepcionista responde, entende quem é o contato e move o lead **sem sair da conversa**.

- **Lista (esquerda):**
  - busca no topo;
  - filtros em pílulas: Todas · Aguardando humano · Com a Ana · Minhas · Não atribuídas;
  - cada item com avatar, nome, prévia da última mensagem, hora e selo de não lidas;
  - **marca visível de quem está atendendo**: a Ana (roxo) ou o nome da pessoa;
  - itens em "Aguardando humano" com tempo de espera em destaque (âmbar acima de 15 min, vermelho acima de 1 h).
- **Conversa (centro):**
  - balões no padrão WhatsApp; as mensagens da Ana têm um selo discreto "Ana";
  - campo de resposta fixo embaixo, com anexo, áudio e respostas rápidas;
  - no topo, o nome, a etapa atual do funil como **chip colorido** (na cor da etapa) e o botão **"Assumir conversa"** quando a Ana está atendendo.
- **Painel do contato (direita):** o cartão aberto do Pipefy em versão compacta:
  - dados do contato;
  - **"Mover para etapa"** com os botões coloridos;
  - próximo agendamento;
  - etiquetas;
  - histórico de atividades.
- **Celular:**
  - a lista ocupa a tela; ao tocar numa conversa, ela desliza da direita (transição *page side-by-side*);
  - o painel do contato abre como gaveta de baixo para cima;
  - o campo de resposta acompanha o teclado.

### 5.2 Funil — prioridade 2
- **Quadro no padrão da seção 3.2**, com a etapa colorida, a contagem e o selo de atrasados.
- Barra do funil em duas linhas (seção 3.1): seletor de funil · abas **Quadro / Lista** · busca "Procurar no funil" · filtro (responsável, etiqueta, origem, período).
- **Cartão do lead:**
  - nome;
  - telefone;
  - origem (Instagram, indicação…);
  - procedimento de interesse;
  - responsável;
  - **dias na etapa** ("há 3 dias", em vermelho se passar do prazo da etapa);
  - próximo agendamento, se houver;
  - contadores de mensagens e anexos;
  - selo "Ana atendendo".
- **Arrastar e soltar** entre colunas continua existindo, e **mover por clique** também (botões do painel). No celular, mover é sempre por clique.
- O cartão aberto segue a seção 3.3, e "Abrir conversa" é um botão de destaque.
- **Volume grande:** as colunas carregam em páginas, com rolagem infinita e esqueleto, para nunca travar com centenas de cartões.
- **Celular:** uma coluna por vez, deslizando para os lados, com o seletor de etapas em abas no topo.

### 5.3 Painel — prioridade 3
- **Visão por papel** (pedido do Matheus):
  - **Usuário** (vendedor, recepcionista): "**Meu mês**" mostra os números **dele**, ou seja, conversas atendidas, leads movidos, agendamentos marcados, comparecimentos, vendas e a comparação com o mês anterior.
  - **Admin:** "**Clínica**" mostra os números gerais, o ranking da equipe, IA × equipe, o funil por etapa e o comparecimento. Um seletor alterna para "Meu mês".
- Linha de indicadores em cartões grandes, com o número em destaque, a variação (↗ verde / ↘ vermelho) e a legenda curta. Os números mudam com transição suave (*number subtle change*).
- Abaixo, os blocos atuais (funil por etapa, novos contatos por dia, aguardando humano, próximos agendamentos), redesenhados no novo sistema.
- **Dependência de backend:** os números "por usuário" precisam de filtro por responsável na API do painel. Confirmar o que já existe antes de desenhar. Se não existir, abrir uma tarefa própria e não inventar números no front.

## 6. Textos da interface (aplicar `design:ux-copy`)

- pt-BR com acentos, tom **elegante e direto**, falando com a recepcionista ("você").
- **Botões começam com verbo** e dizem o resultado: "Assumir conversa", "Mover para Confirmado", "Marcar avaliação". Nada de "OK" ou "Enviar" solto.
- **Estados vazios** dizem o que é, por que está vazio e como começar. Exemplo: "Nenhuma conversa esperando você. Quando um contato pedir atendimento humano, ele aparece aqui."
- **Erros** dizem o que aconteceu, por que e o que fazer. Sem códigos técnicos.
- O mesmo nome para a mesma coisa em todo o produto: lead/contato, etapa, funil, Ana. Fechar um glossário curto no começo do trabalho.
- **Nenhum preço do Nexo aparece no produto.** Valores de venda da clínica podem aparecer.

## 7. Responsividade (requisito, não extra)

- Três tamanhos testados em todas as telas: **celular 390 px**, **notebook 1280 px**, **monitor 1920 px**.
- No celular, a barra lateral vira **barra inferior** com 5 itens (Conversas, Funil, Painel, Agenda, Mais).
- Alvos de toque de no mínimo 44 px. Nada de informação que só aparece ao passar o mouse.
- Teste de ponta a ponta (Playwright) com capturas nos 3 tamanhos para as 3 telas prioritárias.

## 8. Movimento (aplicar `transitions-dev`)

Usar só as transições do catálogo, com os tokens de duração e curva dele:
- *modal* para o cartão aberto;
- *panel reveal* para o painel do contato;
- *page side-by-side* para a lista → conversa no celular;
- *skeleton reveal* para os carregamentos;
- *tabs sliding* para as abas Quadro/Lista e os filtros;
- *number subtle change* para os indicadores;
- *notification badge* para as não lidas;
- *toast* para confirmações ("Lead movido para Confirmado · Desfazer").

Todas respeitam `prefers-reduced-motion`.

Quando houver uma referência gravada de um movimento específico do Pipefy (abrir o cartão, por exemplo), usar o `reanimate` para medir tempo e curva e conferir o clone quadro a quadro (nível *motion-faithful*: mesma sequência e tempo, com a marca do Nexo).

## 9. Regras do projeto (inegociáveis)

- Código em `C:\dev\nexo`, ramo `v1`. Nada de push, PR ou merge sem o Matheus pedir.
- **Não instalar dependência nova sem dizer por quê.** Preferir CSS e o que o projeto já usa (React 19, TanStack Router/Query, `styles/app.css`, `styles/transitions.css`).
- Os testes existentes continuam passando. Cada tela ganha testes novos do comportamento que mudou (mover por clique, filtros, visão por papel).
- Antes de dizer que terminou, mostrar a saída de lint, typecheck, testes e e2e. Os testes rodam pacote a pacote, porque a máquina tem 8 GB.
- O modo demonstração (`VITE_MOCKS=1`) continua funcionando, com dados de exemplo fictícios.
- Acessibilidade WCAG 2.1 AA: contraste, foco visível, navegação por teclado, rótulos de leitor de tela.

## 10. Processo de execução

1. **Sistema visual primeiro** (1 entrega): tokens de cor (marca, IA, 8 cores de etapa, estados), tipografia, espaçamentos, raios, sombras e os componentes base (botão, pílula, chip, cartão, campo com rótulo miúdo, esqueleto, modal, gaveta). Uma página de amostra no modo demonstração para o Matheus aprovar.
2. **Conversas:** maquete → aprovação → implementação → testes → capturas nos 3 tamanhos.
3. **Funil:** mesmo ciclo.
4. **Painel:** mesmo ciclo, depois de confirmar a API por usuário.
5. **Varredura final:** as outras telas herdam o sistema, com revisão de textos (ux-copy) e de acessibilidade.

## 11. Fora desta rodada

- Mudanças de regra de negócio (papéis novos como gestor/vendedor, OKRs, insights de IA). Estão no brainstorming de papéis, que é separado.
- Telas que o Pipefy tem e o Nexo não precisa agora: portal, formulários públicos, automações visuais, modelos.
- Qualquer mudança no WhatsApp/Evolution, no n8n ou na Ana.

## 12. Riscos a observar

- **Go-live em 10/12:** o redesenho **não entra antes do go-live**. Ele segue no ramo `v1` depois, para não arriscar a estreia da Be essence com uma interface recém-trocada.
- O cartão aberto em 3 colunas não cabe no celular. Lá ele vira uma página com seções em abas.
- Cores por etapa: com mais de 8 etapas, elas se repetem. Verificar o contraste do texto sobre cada uma.
