# Nexo CRM (nome provisório)

> Versão 0.4 — 2026-12-03 — v0.3 + duas correções do Matheus: a primeira página é um **painel geral** com dashboards (padrão dos CRMs de mercado) e os planos ficam **sem faixa de preço** até o benchmark dele; API de agentes aberta a partir do Profissional. **Aprovada pelo Matheus em 2026-12-03** ("pode continuar"). Plano de implementação: `docs/PLANO.md`.
> Prazo da v1: **10/12/2026**, em uso real pela equipe da Be essence.

## Problema

Negócios que vendem pelo WhatsApp operam com o número da empresa em celulares, agente de IA em n8n, agenda em outro sistema e nenhuma visão consolidada. O gestor não sabe quantos leads entraram, em que etapa estão, quem atendeu, em quanto tempo e quantos agendaram.

Hoje, na Be essence (clínica de estética, unidades Canoas e Capão da Canoa/RS):

- A equipe atende pacientes pelo celular no número oficial da clínica (~1 evento por minuto).
- A **Ana** (SDR de IA da I.Ara) atende e qualifica leads **no mesmo número**, rodando em **n8n + Evolution API** na VPS da I.Ara, em produção desde 04/11/2026. Ela se cala quando a equipe entra na conversa e avisa o Lucas por WhatsApp quando há handoff.
- O estado de cada lead (`status_funil`, procedimento, unidade, temperatura, handoff) fica num Postgres usado pelo n8n.
- O Lucas confirma pré-reservas manualmente na Tua Agenda.

Nada disso aparece num painel. Kommo e HubSpot resolvem parte, mas não trazem os agentes da I.Ara nem permitem revenda private label.

## Visão (além da v1)

Plataforma SaaS multi-tenant: CRM + caixa de WhatsApp + **agentes de IA nativos** (catálogo da I.Ara, skills liberadas por plano Premium) + integrações via webhook e API, **revendida em private label** por parceiros. Três camadas: plataforma (I.Ara) → parceiro revendedor → cliente final.

A v1 é a fundação: o CRM base funcionando para a Be essence, com decisões que não fecham a porta ao resto (multi-tenant desde o primeiro dia; agente tratado como um usuário do sistema; funil e campos configuráveis; eventos registrados na linha do tempo).

A Ana em n8n é um **módulo opcional** para clientes que contratam as soluções de IA da I.Ara junto com o CRM — no produto, é o **módulo IA**. A **API de agentes** (conectar um agente ou automação própria, em n8n ou outra ferramenta) é liberada **a partir do plano Profissional**; o que fica exclusivo do **Premium** é o módulo IA da I.Ara (catálogo de agentes e skills prontas). Na Be essence o modelo de operação é: **a IA atende como SDR e passa o bastão para um humano dar sequência** — a caixa do CRM é onde o humano continua. A ligação é pela **API do CRM**: o workflow da Ana no n8n chama o CRM (autenticado como agente da organização Be essence) a cada mudança de estado do lead, e o CRM move o card e preenche os campos. A Be essence recebe o Premium liberado por ser quem está investindo na ferramenta.

## Usuários

- **Superadmin** (Matheus): cria organizações e seus admins, vincula conexões de WhatsApp, acompanha saúde (conexões, falhas de webhook/sync). Pode entrar em qualquer organização.
- **Admin** (dono/gestor do cliente; na Be essence, o Lucas): configura time, funil e etapas, campos, agenda e Google; vê dashboards; também atende.
- **Usuário** (time do cliente: recepção, atendentes): atende na caixa, move cards, agenda, consulta a ficha do contato. Usa muito **pelo celular**.
- **Agente** (já na v1, via API): a Ana aparece como autor de mensagens e de mudanças de etapa, autenticada por chave de API da organização; não tem login nem tela. Disponível a partir do plano Profissional (API de agentes); agentes do catálogo da I.Ara são Premium.
- *(fase 2+)* Parceiro revendedor, entre superadmin e admin. Agentes nativos (motor dentro do CRM).

## Planos e limites (v1: definidos pelo superadmin, sem cobrança)

Cada organização tem um **plano**, que liga/desliga funcionalidades e define limites. Na v1 o superadmin escolhe o plano ao criar a organização (pode trocar depois ou ajustar um limite específico); cobrança, upgrade por autoatendimento e planos do parceiro ficam para a fase 3. Os nomes e números abaixo são **proposta inicial** calibrada pela pesquisa de mercado (`reports/Planos e limites de CRMs concorrentes.md`); mudar um número é configuração, não código.

| | Essencial | Profissional | Premium |
|---|---|---|---|
| Pipelines (funis) | 2 (até 12 etapas) | 5 (até 20 etapas) | ilimitados (teto técnico 30) |
| Usuários incluídos | 2 | 5 | 10 |
| Conexões de WhatsApp (números) | 1 | 3 | 5 |
| Caixa, contatos, funil, agenda própria, Google Calendar, dashboards | ✓ | ✓ | ✓ |
| Card automático em nova conversa | ✓ | ✓ | ✓ |
| Automações de funil (gatilho → ação; fase 3) | — | até 50 ativas | até 250 + API/webhooks |
| **API de agentes e integrações** (aberta): chave de API por agente, `POST /api/v1/agent/leads`, conectar agente ou automação própria (n8n, Make, código) que move o funil e preenche campos | — | ✓ | ✓ |
| **Módulo IA da I.Ara**: agentes do catálogo, skills prontas, agentes nativos (fase 2) | — | — | ✓ |

**Preços: fora desta SPEC** (decisão do Matheus, 2026-12-03). Ele fará um benchmark próprio antes de definir valores; a pesquisa serve só de referência. Na v1 o sistema não exibe preço em lugar nenhum: o aviso de limite diz "Disponível no plano X", sem valor.

Leitura da pesquisa (03/12/2026): só o degrau grátis → pago dos concorrentes usa quantidade de funis como barreira (RD Station Free 1 funil, Agendor Gratuito 1 funil, HubSpot Free 0 pipelines personalizados); Kommo, Pipedrive e Ploomes não limitam funis. Os eixos reais de preço são **usuários mínimos** (RD, Agendor e Ploomes exigem 4), **números de WhatsApp** (Kommo 1/3/ilimitado; número avulso R$ 49–599 no mercado) e **automação/IA** (agente autônomo só no tier mais caro: Agendor Intelligence R$ 299/usuário, Kommo Pro). Há espaço vazio para CRM + WhatsApp + automação + IA abaixo de R$ 400/mês para 1–5 usuários, que é onde o Nexo entra.

Regras:
- Limite atingido → o botão (ex.: "Novo pipeline") continua visível, mas abre o aviso "Disponível no plano X" em vez de criar; a API devolve `403 plan_limit` com o nome do limite.
- Rebaixar o plano não apaga nada: pipelines e conexões além do limite ficam **somente leitura** até caber.
- **Be essence: Premium**, liberado pelo Matheus (cortesia a quem está investindo na ferramenta).

## v1 — funcionalidades

### F1. Acesso, organizações e papéis

Como superadmin, quero criar uma organização e seu admin para colocar um cliente no ar sem mexer em banco.
Como admin, quero convidar meu time para que cada pessoa tenha seu próprio login.

Critérios de aceite:
- [ ] Dado um superadmin logado, quando cria uma organização (nome, fuso, e-mail do admin), então o admin recebe convite por e-mail e, ao aceitar e definir senha, entra nessa organização com papel `admin`.
- [ ] Dado um admin logado, quando convida um e-mail com papel `usuario` ou `admin`, então a pessoa entra **só** nessa organização com esse papel; o admin pode desativar membros.
- [ ] Dado um usuário de uma organização, quando tenta acessar dado de outra (URL, API, WebSocket), então recebe 404/403 e nada vaza (toda consulta filtra pela organização da sessão; RLS no Postgres como segunda barreira).
- [ ] Login por e-mail e senha, recuperação de senha, sessão que persiste no celular.
- [ ] Superadmin troca de organização por um seletor ("entrar como") e tudo que faz fica registrado com o autor real.

### F2. Conexão de WhatsApp (Evolution API)

Como admin, quero ver se o WhatsApp da empresa está conectado e reconectar pela tela quando cair.

Critérios de aceite:
- [ ] Tela **Conexões** mostra, por número: estado (conectado / desconectado / conectando), número, nome do perfil e horário do último evento recebido.
- [ ] Dado um número desconectado, quando o admin clica em "Conectar", então vê o QR code (renovado automaticamente) e, ao lê-lo no celular, o estado muda para conectado em até 10 s.
- [ ] Superadmin vincula à organização uma instância **já existente** da Evolution (caso Be essence: `be-essence`) ou cria uma nova.
- [ ] Dado a conexão cair, então toda a organização vê um aviso fixo "WhatsApp desconectado" até reconectar, e o superadmin vê a organização marcada na lista.
- [ ] Nenhum evento recebido pelo webhook é perdido por erro de processamento: o payload bruto é gravado antes de qualquer regra, e falhas ficam numa lista de reprocessamento.

### F3. Caixa de conversas

Como usuário, quero atender todas as conversas do número da empresa num só lugar, no computador e no celular, vendo também o que a Ana e o celular da equipe mandaram.

Critérios de aceite:
- [ ] Mensagem recebida no WhatsApp aparece na caixa em até 3 s, com nome/número do contato e conteúdo: texto, imagem (miniatura e visualização), áudio (player), vídeo, documento (download), figurinha, localização e contato (ao menos como texto descritivo).
- [ ] Mensagens enviadas pela equipe **pelo celular** e pela **Ana** (via API do n8n) aparecem na conversa com a marcação de quem enviou ("Celular da clínica", "Ana", ou o nome do usuário do CRM).
- [ ] Usuário envia texto, imagem e documento pela caixa; cada mensagem mostra o estado (enviando, enviada, entregue, lida, falhou com "tentar de novo").
- [ ] Lista de conversas ordenada pela última mensagem, com contador de não lidas, filtros **Todas / Minhas / Não atribuídas / Resolvidas** e busca por nome ou número.
- [ ] Atribuir conversa a um membro; marcar como resolvida; conversa resolvida reabre sozinha quando chega mensagem nova.
- [ ] Painel lateral com a ficha do contato e o card do funil (etapa, campos, responsável) editáveis sem sair da conversa.
- [ ] Conversa que a Ana está conduzindo (card no pipeline da Ana, sem handoff nem atendimento humano — estado que o CRM conhece pelos eventos que o n8n envia, ver F6) mostra o estado **"Ana está atendendo"** e o campo de resposta desabilitado, com a explicação. A equipe responde pela caixa **depois do handoff** (ou pelo celular, como hoje). Conversas fora do pipeline da Ana respondem normalmente. O botão "Assumir conversa" fica para a v1.1 (exige um webhook de volta no n8n que grave `atendimento_humano`).
- [ ] Mensagem nova ou handoff gera **som e badge** no título/ícone com o app aberto (Web Push com o app fechado fica para a v1.1).
- [ ] Atualização em tempo real para todos os membros (mensagem nova, atribuição, leitura) sem recarregar.
- [ ] No celular: lista e conversa em telas separadas, campo de texto visível com o teclado aberto, instalável na tela inicial (PWA).
- [ ] Conversas em grupo, status/stories e newsletters são ignorados (não aparecem na caixa).

### F4. Contatos

Como usuário, quero a ficha de cada pessoa com histórico de tudo que aconteceu com ela.

Critérios de aceite:
- [ ] Contato criado automaticamente na primeira mensagem (nome do perfil do WhatsApp, número em E.164, foto quando disponível).
- [ ] Lista com busca por nome/telefone e filtros por tag, etapa do funil e origem.
- [ ] Ficha com campos padrão (nome, telefone, e-mail, origem, tags, observações) e, na Be essence, os campos vindos da Ana (procedimento, unidade, temperatura, handoff) como campos fixos do módulo IA. **Campos personalizados** definidos pelo admin ficam para a v1.1 (o `fields` jsonb já os suporta).
- [ ] Linha do tempo do contato: mensagens (resumo por conversa), mudanças de etapa, agendamentos, atribuições e edições, com autor (usuário, Ana, sistema) e hora.
- [ ] Criar contato manualmente e iniciar conversa a partir dele.

### F5. Funis (kanban)

Como admin, quero criar meus funis e desenhar as etapas de cada um; como usuário, quero arrastar os cards e ver tudo que importa neles.

Critérios de aceite:
- [ ] Admin **cria, renomeia, reordena e arquiva pipelines** (até o limite do plano) e edita as etapas de cada um (nome, cor, ordem, chave técnica), define a etapa inicial e marca etapas como ganho ou perda. Um pipeline é o padrão (recebe os cards automáticos).
- [ ] Dado o limite de pipelines do plano atingido, quando o admin clica em "Novo pipeline", então vê o aviso "Disponível no plano X" e nada é criado.
- [ ] Dado "criar card automaticamente" ligado no pipeline padrão, quando um contato novo abre conversa, então um card é criado na etapa inicial, ligado ao contato e à conversa (todos os planos — *escolha do construtor*, ver Decisões).
- [ ] Card pertence a um pipeline; mover para outro pipeline é ação de menu (escolhe pipeline e etapa) e fica na linha do tempo.
- [ ] Arrastar card entre etapas registra evento na linha do tempo e atualiza a tela dos outros membros em tempo real.
- [ ] Card mostra título, contato, valor (R$), responsável, tags, campos escolhidos pelo admin e tempo desde a última interação; um clique abre a conversa.
- [ ] Seletor de pipeline no topo do kanban; filtros por responsável, tag, etapa e período; busca; contagem e soma de valor por coluna.
- [ ] Etapas usadas por um agente (F6) podem ser renomeadas e recoloridas, mas não apagadas enquanto o mapa do agente apontar para elas (a tela avisa).
- [ ] Be essence sai com o pipeline **"Atendimento Ana"** pré-carregado como padrão, etapas = `RA-15`: Novo → Informado → Qualificado → Pré-reservado → Confirmado → Pós-atendimento; laterais: Não compareceu, Inativo.

### F6. API de agentes — Ana conectada pela API (a partir do Profissional; Be essence)

Como gestor da Be essence, quero que o card de cada lead siga automaticamente o que a Ana identificou na conversa, sem ninguém digitar.

Como funciona: o CRM expõe uma **API de agentes**; o workflow da Ana no n8n ganha um nó HTTP que chama essa API sempre que grava o estado do lead. O CRM é quem move o card. Nada é lido nem escrito no banco da Ana em operação normal.

Quem tem acesso (decisão do Matheus, 2026-12-03): a API é **aberta a partir do plano Profissional**, para qualquer cliente conectar o agente ou a automação que já tem. O **Premium** acrescenta o módulo IA da I.Ara (agentes do catálogo e skills). A Be essence é Premium, então tem os dois.

Critérios de aceite:
- [ ] Superadmin cria, na organização, um **agente** (nome "Ana", pipeline alvo, mapa `status_funil → etapa`, mapa de campos) e gera a **chave de API** dele (mostrada uma vez; guardada como hash). Disponível do Profissional para cima; no Essencial o botão "Novo agente" abre o aviso "Disponível no plano Profissional".
- [ ] `POST /api/v1/agent/leads`, autenticado pela chave, recebe o estado do lead (telefone, `status_funil`, procedimento, unidade, temperatura, origem/campanha, `em_handoff` + tipo/motivo/destino, pré-reserva, opt-in de follow-up, `atualizado_em`, id do evento). O payload bruto é gravado antes de qualquer regra (como os eventos da Evolution); resposta em < 300 ms; o worker processa.
- [ ] Dado um evento válido, então em até 10 s o card do lead (casado pelo telefone; contato e card criados se não existirem) está na etapa mapeada e com os campos atualizados; a linha do tempo registra "Ana moveu para X" com autor `agent:ana`.
- [ ] Eventos repetidos ou fora de ordem não regridem o card (idempotência pelo id do evento e por `atualizado_em`). Movimentos manuais no CRM permanecem até o próximo evento da Ana.
- [ ] Card com `em_handoff = true` exibe selo "Handoff → Lucas / Dra. Alessandra / Equipe" com o motivo; o selo sai quando chega evento com o handoff resolvido. O instante do handoff fica na linha do tempo (base da métrica "resposta humana após handoff").
- [ ] Evento inválido (chave errada, plano sem API, telefone ausente) devolve 401/403/422 e fica registrado; falhas de processamento aparecem na tela de Saúde do superadmin e nunca interrompem a Ana (no n8n, o nó HTTP tem timeout curto e "continuar em caso de erro").
- [ ] A mudança no workflow da Ana (`40qdXGZaPwFinIZx`) é feita **primeiro numa cópia** apontando para a organização de teste e a instância `nexo-dev`; só vai para a produção no dia 09/12, com ok do Matheus na hora. O nó é aditivo: nenhuma lógica existente da Ana muda.
- [ ] *(escolha do construtor)* **Carga inicial** no go-live: leads da Ana atualizados nos últimos 60 dias entram com as datas originais (não contam como "novos" no período), por uma leitura única do Postgres da Ana (usuário só leitura) ou por uma execução única no n8n que reenvia os leads — o que for mais simples na hora. Histórico de mensagens anterior ao go-live **não** é importado (v1.1, se fizer falta).
- [ ] *(limitação conhecida da v1)* Respostas enviadas pela caixa após o handoff **não** renovam o silêncio de 48 h da Ana (só mensagens do celular renovam, porque envios pela API não voltam como evento para o n8n). Passadas 48 h a Ana volta a responder dúvidas sem retomar a venda, e aparece na conversa com o selo "Ana". Resolvido na v1.1 com "Assumir conversa" (webhook CRM → n8n).
- [ ] O mesmo mecanismo (agente + chave + mapas) serve para outros clientes com agentes em n8n, sem código novo.
- [ ] *(escolha do construtor)* **Pré-reserva**: a Ana não grava data/hora estruturada (o agente de agenda dela está desativado; ela só registra o pedido no handoff). No CRM a pré-reserva aparece no card como campo + selo "Pedido de agendamento" com o texto capturado; o agendamento na Agenda é criado pelo Lucas **a partir do card, com um clique e campos pré-preenchidos**.

### F7. Agenda com Google Calendar

Como usuário, quero agendar direto da conversa, ver a agenda da clínica por profissional e unidade, e ter os agendamentos no meu Google Calendar.

Critérios de aceite:
- [ ] Calendário da organização com visões dia / semana / mês, filtros por profissional (usuário) e unidade/local.
- [ ] Criar agendamento a partir da conversa, do card ou do calendário: contato, data/hora, duração, profissional, unidade, procedimento/assunto, observação; estados **pré-reservado, confirmado, realizado, não compareceu, cancelado**.
- [ ] Agendamento aparece na linha do tempo do contato e no card (próximo agendamento).
- [ ] Admin define horário de funcionamento por unidade; agendar fora dele exige confirmar um aviso (não bloqueia).
- [ ] Usuário conecta a **própria conta Google** (Gmail pessoal ou Workspace) em Configurações › Minha conta e escolhe o calendário alvo (padrão: o principal); pode desconectar.
- [ ] Agendamento criado, alterado ou cancelado no CRM vira evento no Google do profissional em até 30 s (worker com retentativa); o agendamento mostra o estado do sync (ok / pendente / erro com motivo).
- [ ] Eventos que já existem no Google do profissional (janela de −7 a +60 dias) aparecem na Agenda do CRM como blocos **somente leitura** "Google", atualizados a cada 5 min — para a equipe ver quando o profissional está ocupado.
- [ ] *(limitação conhecida da v1)* O sync é CRM → Google. Mudar no Google um evento criado pelo CRM não volta para o CRM (mão dupla na v1.1). A agenda própria funciona inteira sem conta Google conectada — se o Google travar algo no dia, o go-live acontece sem ele e o sync entra dias depois.
- [ ] *(decisão)* App OAuth do Google **externo**, com status **"Em produção" sem verificação**: funciona para Gmail pessoal, os tokens não expiram (em modo teste expirariam em 7 dias), o Google mostra a tela "app não verificado" na hora de conectar (a equipe clica em "Avançado → Acessar") e o app fica limitado a **100 usuários** no total. Escopos: `calendar.events` (+ `calendar.calendarlist.readonly` para listar calendários; se complicar, só o calendário principal). Domínio autorizado `iaraautomacoes.com.br` verificado no Search Console. A **verificação** (sem tela de aviso, sem limite de 100) exige página de política de privacidade no domínio próprio → v1.1.

### F8. Painel geral e relatórios

Como gestor, quero que a primeira tela depois do login seja um **painel geral** com os indicadores do atendimento, do funil e da agenda, no padrão dos CRMs de mercado (HubSpot "Painéis", Kommo "Painel"): uma grade de widgets, cada um com um número ou gráfico, e um filtro de período que vale para a tela toda.

Critérios de aceite:
- [ ] O **Painel** é a página inicial após o login e o primeiro item da navegação. **Relatórios** é a tela detalhada (mesmos dados, gráficos maiores, por unidade).
- [ ] Filtro de período (hoje, 7 dias, 30 dias, personalizado) e de pipeline/unidade aplicados a toda a tela; cada cartão mostra a variação em relação ao período anterior.
- [ ] Cartões: novos contatos, conversas abertas, aguardando resposta (contato falou por último há mais de 15 min), tempo da 1ª resposta, agendamentos no período, comparecimento (%), vendas fechadas (soma dos cards que entraram na etapa de ganho).
- [ ] Widgets do painel na v1: funil por etapa com conversão; leads por dia (linha no período); mensagens IA × equipe; agendamentos por estado; próximos agendamentos (hoje e amanhã); conversas aguardando humano.
- [ ] Funil (em Relatórios): cards por etapa agora; entradas e saídas no período; conversão etapa a etapa; tempo médio em cada etapa.
- [ ] *(v1.1)* Origem dos leads, ranking da equipe (conversas atribuídas, mensagens enviadas, tempo médio de resposta), metas do mês, personalizar/arrastar widgets, exportar.
- [ ] *(escolha do construtor)* Tempo de resposta separa IA e humano: "1ª resposta (qualquer autor)" e "resposta humana após handoff" (relógio começa no instante do handoff, gravado na linha do tempo pelo evento da Ana). "Aguardando resposta" só conta conversas em que se espera um humano: em handoff, em atendimento humano, ou fora do funil da Ana.
- [ ] Cada número leva à lista filtrada correspondente (sem número "solto" que não bate com a lista).
- [ ] Carrega em até 2 s com 10 mil mensagens/mês (agregação no banco, não no navegador).

## Fora da v1 (roadmap)

**v1.1 — as duas semanas seguintes ao dia 10, com calma e qualidade**
- Google Calendar: **verificação do app** no Google (política de privacidade no domínio próprio; some a tela de aviso e o limite de 100 usuários) e sync de **mão dupla**.
- Web Push: aviso no celular com o app fechado.
- "Assumir conversa" para leads que a Ana está atendendo: webhook CRM → n8n que grava `atendimento_humano` (e renova o silêncio de 48 h).
- Campos personalizados; dashboards completos (origem, por membro).
- Planos: cobrança (Asaas/Stripe), upgrade por autoatendimento, aviso de limite próximo.
- Tarefas e lembretes ("me lembra de retornar quinta") com aviso na tela.
- API pública completa com chave por organização (criar contato, mover etapa, enviar mensagem — a v1 tem só a API de agentes, que recebe o estado do lead) e **webhooks de saída** (contato criado, etapa mudou, mensagem recebida, agendamento criado).
- Importar contatos por CSV; mesclar duplicados; importar histórico de mensagens da Evolution, se fizer falta.
- Migração para o domínio definitivo (compra prevista após a v1.1): reinstalar o PWA nos celulares, reconfigurar webhook global e Google.

**Fase 2 — agente SDR nativo (o que o parceiro vende)**
- Motor de agentes dentro do CRM: a Ana (e o catálogo da I.Ara) como usuário do sistema, com memória por conversa, debounce, "humano falou, robô cala", handoff com briefing, auditoria por ação.
- Controle da Ana pelo CRM: pausar numa conversa, ver handoffs como tarefas; o CRM passa a ser a fonte do estado do lead (a API de agentes vira mão dupla, depois substitui o n8n).
- Conteúdo do negócio (procedimentos, preços, promoções, horários) editável no CRM e lido pelo agente.

**Fase 3 — plataforma**
- Private label: parceiro revendedor (papel, painel, marca, domínio, e-mails), planos e cobrança do parceiro, gating de skills (Premium).
- Aba de agentes (catálogo): marketing, campanhas/disparos WhatsApp e e-mail (Gmail), relatórios de campanha, atendimento.
- Automações (gatilho → ação) e integrações amplas (Meta Ads/CTWA, Instagram DM, Google Sheets, RD Station, Asaas…).

**Depois**
- Agentes de voz (ligações), edição de vídeo via ferramenta externa, WhatsApp Cloud API oficial (coexistência), B.I. avançado, cobrança ao cliente final dentro do CRM, permissão "só minhas conversas", app nativo.

## Telas

- **Login / Convite / Recuperar senha** — entrar; aceitar convite definindo senha.
- **Superadmin › Organizações** — lista com plano, estado da conexão e último evento; criar organização (com plano); "entrar como"; agentes e chaves de API da organização.
- **Superadmin › Saúde** — últimos eventos de webhook, falhas e reprocessamento; estado dos syncs de fonte externa.
- **Painel (página inicial)** — grade de widgets (cartões, funil, leads por dia, IA × equipe, agendamentos, próximos agendamentos, aguardando humano) com filtro de período; cada número abre a lista correspondente.
- **Caixa** — três colunas no desktop (conversas / chat / ficha+card); no celular, uma tela por vez. Ação principal: responder.
- **Funil** — kanban por pipeline, filtros, soma por coluna. Ação principal: arrastar card. Celular: colunas roláveis na horizontal, mover por menu.
- **Contatos** — lista + ficha com linha do tempo. Ação principal: encontrar e abrir a conversa.
- **Agenda** — calendário dia/semana/mês. Ação principal: criar/confirmar agendamento.
- **Relatórios** — versão detalhada do painel: gráficos maiores, por unidade, com filtro de período.
- **Configurações (admin)** — Time (convites, papéis), Funis (pipelines e etapas, com o limite do plano visível), Conexões (WhatsApp, QR), Agenda (unidades, horários), Minha conta (conectar Google), Organização (nome, logo, fuso; plano atual só leitura). Campos personalizados: v1.1.

Idioma: português do Brasil. Fuso padrão: America/Sao_Paulo (configurável por organização). Visual: limpo, denso, sem cara de template; a marca I.Ara na v1 (nome do produto a definir), preparado para troca de logo/cores por organização/parceiro depois.

## Dados

Todas as tabelas de negócio têm `organization_id`, `created_at`, `updated_at`. Isolamento: a API resolve a organização pela sessão e toda consulta filtra por ela; o Postgres tem RLS com variável de sessão (`app.organization_id`) como segunda barreira. Superadmin lê tudo, com registro em `audit_log`.

- **organizations** (Better Auth `organization` + colunas próprias) — nome, slug, logo, fuso, **plano** (`essencial` | `profissional` | `premium`), `limit_overrides` (jsonb, ajustes do superadmin), configurações (jsonb). Leitura: membros. Escrita: superadmin; admin edita nome/logo/fuso. Os limites por plano ficam em código (`packages/shared`) na v1; viram tabela quando o parceiro puder criar planos.
- **users / sessions / accounts** (Better Auth) — nome, e-mail, avatar, `role` da plataforma (`superadmin` via plugin admin); `accounts` guarda o vínculo Google (tokens cifrados).
- **memberships** (Better Auth `member`) — usuário × organização, papel (`admin` | `usuario`), ativo. Escrita: admin da organização, superadmin.
- **invitations** (Better Auth `invitation`) — e-mail, organização, papel, expira, estado.
- **whatsapp_connections** — organização, `instance_name` (Evolution), número, nome do perfil, estado, último evento em, apikey da instância (cifrada). Escrita: superadmin; admin só reconecta.
- **contacts** — organização, nome, telefone E.164, `wa_jid`, e-mail, foto, origem, tags[], campos (jsonb), opt-in, observações. Único por (organização, telefone).
- **custom_field_definitions** — organização, entidade (contato | card), chave, rótulo, tipo, opções, ordem.
- **conversations** — organização, conexão, contato, estado (aberta | resolvida), atribuída a, última mensagem em, não lidas, `ai_paused` (reservado p/ fase 2).
- **messages** — organização, conversa, `wa_message_id` (único por conexão), direção (entrada | saída), **autor** (`contact` | `user:<id>` | `agent:<id>` | `team_phone`), tipo (texto, imagem, áudio, vídeo, documento, figurinha, localização, contato, outro), texto, mídia (chave no bucket S3, mime, tamanho), estado (enviando, enviada, entregue, lida, falhou), enviada em, bruto (jsonb).
- **webhook_events** — organização, **origem** (`evolution` | `agent_api`), conexão ou agente, evento, `instance`, payload bruto, recebido em, processado em, erro. Gravado antes de qualquer regra; base do reprocessamento.
- **agents** — organização, nome ("Ana"), pipeline alvo, mapa `status_funil → stage.key` (jsonb), mapa de campos (jsonb), ativo, último evento em, último erro. Escrita: superadmin.
- **api_keys** — organização, agente, prefixo visível, hash, criada por, último uso em, revogada em.
- **pipelines** — organização, nome, criar card automaticamente (bool), padrão (bool).
- **stages** — pipeline, nome, chave, cor, ordem, tipo (aberta | ganho | perda), inicial (bool).
- **deals** (cards) — organização, pipeline, etapa, contato, conversa, título, valor, responsável, tags[], campos (jsonb), entrou na etapa em, fechado em, origem (`manual` | `auto` | `agent`).
- **timeline_events** — organização, contato, card (opcional), tipo (mensagem, etapa, agendamento, atribuição, edição, sync), autor, dados (jsonb), ocorrido em. Alimenta linha do tempo e dashboards de funil.
- **appointments** — organização, contato, card, profissional (usuário), unidade, início, fim, assunto, observação, estado, `google_event_id`, sync (ok | pendente | erro + mensagem).
- **locations** (unidades) — organização, nome, endereço, horários de funcionamento (jsonb).
- **google_calendar_links** — usuário, conta Google (`accounts`, tokens cifrados), calendário alvo, `sync_token`, conectado em, último sync em, último erro.
- **google_events_cache** — usuário, `google_event_id`, início, fim, título, atualizado em (blocos somente leitura na agenda; apagado ao desconectar).
- **audit_log** — quem (inclusive "superadmin entrando como"), o quê, quando, organização.

## Integrações

- **Evolution API** (já na VPS da I.Ara, v2.3.x, imagem com versão fixa):
  - **Webhook global** (`WEBHOOK_GLOBAL_ENABLED`, `WEBHOOK_GLOBAL_URL` → endpoint do CRM com segredo na URL) para receber eventos de **todas** as instâncias sem tocar no webhook por instância da Ana nem no n8n. Eventos: `MESSAGES_UPSERT`, `MESSAGES_UPDATE`, `SEND_MESSAGE` (mensagens que a Ana/n8n e o próprio CRM enviam pela API), `CONNECTION_UPDATE`, `QRCODE_UPDATED`, `CONTACTS_UPDATE`. Variáveis confirmadas no `.env.example` oficial (lido em 2026-12-02): `WEBHOOK_GLOBAL_ENABLED`, `WEBHOOK_GLOBAL_URL`, `WEBHOOK_GLOBAL_WEBHOOK_BY_EVENTS=false`, eventos por `WEBHOOK_EVENTS_<NOME>` (inclui `SEND_MESSAGE`), retry nativo (`WEBHOOK_RETRY_MAX_ATTEMPTS` etc.). **Não confirmado na documentação:** se o global roda em paralelo ao webhook por instância da Ana — é o **primeiro teste da fatia de conexão, numa instância de teste**, antes de qualquer mudança na produção. Ativação exige reiniciar o serviço da Evolution (sessão persiste no Postgres dela; em Swarm, `docker service update --force`, nunca `docker restart`). **Só com ok do Matheus na hora.** Se o webhook global se mostrar inviável, plano B: RabbitMQ/WebSocket da Evolution ou webhook por instância com encaminhamento ao n8n. Em desenvolvimento, a instância de teste usa webhook por instância apontando para um túnel local.
  - REST para enviar texto/mídia, baixar mídia em base64, estado da instância, QR, criar instância.
  - O CRM valida que `apikey`/`instance` do payload batem com uma conexão cadastrada; descarta o resto.
- **n8n da Be essence → API de agentes do CRM**: nó HTTP Request no workflow da Ana (`40qdXGZaPwFinIZx`, n8n da I.Ara), logo após cada gravação de `estado_lead`, chamando `POST https://crm.iaraautomacoes.com.br/api/v1/agent/leads` com a chave do agente no header, timeout 5 s e "continuar em caso de erro" (a Ana nunca espera o CRM). Testado numa **cópia** do workflow com a organização de teste e a instância `nexo-dev`; produção no 09/12 com ok do Matheus. O Postgres da Ana só é tocado, se for, numa leitura única para a carga inicial (usuário só leitura).
- **Google Calendar API** *(v1)*: OAuth por usuário (projeto no Google Cloud do Matheus; app **externo, em produção, sem verificação** na v1; escopos `calendar.events` e `calendar.calendarlist.readonly`; domínio autorizado `iaraautomacoes.com.br`; redirect em `https://crm.iaraautomacoes.com.br/...`). CRM → Google pelo worker com retentativa; leitura dos eventos do profissional a cada 5 min (`events.list` com `syncToken`). Tokens cifrados no banco. Implementação via Better Auth (provedor Google com `accessType: offline`, escopos extras e vínculo à conta de e-mail/senha) ou fluxo OAuth próprio — escolha do construtor.
- **Cloudflare R2** (S3): mídia do WhatsApp e logos, bucket privado com URL assinada. Alternativa: Hetzner Object Storage.
- **Resend**: e-mails de convite e recuperação de senha (domínio verificado).
- **Hetzner** (VPS dedicada ao produto, Docker Compose + Caddy): web, API, worker, Postgres e Redis no mesmo servidor — latência zero entre app e banco (lição medida: banco em outra região = ~200 ms por consulta). Evolution e n8n continuam na VPS atual.

## Stack (decidida em 2026-12-02)

Regra do Matheus: **boa e simples** — nada entra na stack sem resolver um problema concreto da v1; na dúvida, a opção mais "chata" e popular.

Monorepo TypeScript (pnpm workspaces + Turborepo), Node 24 LTS (instalado na máquina do Matheus), `strict: true`, Biome (lint + formato), Vitest, Playwright, GitHub Actions.

| Camada | Escolha | Por quê |
|---|---|---|
| Web (`apps/web`) | Vite + React 19 + TanStack Router/Query + Tailwind + shadcn/ui, PWA (`vite-plugin-pwa`) | CRM é app muito interativo e sem SEO: SPA estática servida pelo Caddy, rápida de iterar |
| API (`apps/api`) | Fastify + Zod (`fastify-type-provider-zod`) + OpenAPI (`@fastify/swagger`) + WebSocket (`@fastify/websocket`) | processo sempre ligado para webhooks e tempo real; o OpenAPI vira a API pública da v1.1 |
| Worker (`apps/worker`) | BullMQ + Redis | filas: eventos da Evolution, eventos da API de agentes, download de mídia, sync Google; depois o debounce dos agentes nativos |
| Banco (`packages/db`) | Postgres 16 + Drizzle ORM (migrations versionadas, só aditivas) + RLS por sessão; pgvector disponível para a fase 2 | SQL explícito e tipado; um só schema compartilhado por API e worker |
| Auth | Better Auth (e-mail/senha; plugin `organization` para orgs, convites e papéis; plugin `admin` para superadmin e "entrar como"; Google social para o Calendar) | resolve F1 inteiro sem serviço externo |
| Contratos (`packages/shared`) | Zod schemas e tipos compartilhados web ↔ api ↔ worker | validação na fronteira, uma fonte de verdade |
| Tempo real | WebSocket na API + Redis pub/sub | funciona com 1 ou N instâncias da API |
| Arquivos | Cloudflare R2 (S3) com URL assinada | barato, sem taxa de saída, zero manutenção |
| E-mail | Resend | convites e senha |
| Infra | Docker Compose + Caddy (HTTPS automático) numa VPS Hetzner dedicada; `pg_dump` diário para o R2; deploy por GitHub Actions → SSH (`docker compose pull && up -d`) | tudo versionado no repo; cresce vertical agora, horizontal depois (API sem estado, Redis para WS, Postgres gerenciado quando precisar) |

Alternativas consideradas: Next.js full-stack self-hosted (um framework só, menos estrutura); NestJS + Prisma (mais cerimônia, mais lento em 8 dias); Supabase (descartado por decisão do Matheus).

## Requisitos não funcionais

- **Tempo real**: mensagem do WhatsApp na tela em ≤ 3 s; ações de outros membros refletidas em ≤ 2 s.
- **Celular**: todas as telas de uso diário (caixa, funil, agenda, ficha) usáveis em tela de 360 px; PWA instalável.
- **Segurança**: toda rota resolve a organização pela sessão e filtra por ela (nunca confia num `id` vindo do cliente); RLS no Postgres com variável de sessão como segunda barreira; índice em todo `organization_id` e FK; webhooks com segredo; chaves de API guardadas como hash, com escopo e revogáveis; limites do plano checados na API (nunca só na tela); rate limit em login, envio de mensagem e endpoints que custam dinheiro; tokens de terceiros cifrados; segredos só em variáveis de ambiente, `.env.example` versionado.
- **LGPD**: dados do cliente final em servidor sob controle da I.Ara; mídia privada; opt-in/opt-out registrado no contato; exclusão a pedido fica para v1.1 mas o modelo já permite (apagar contato apaga mensagens e mídia).
- **Confiabilidade**: evento bruto gravado antes de processar; reprocessamento; o CRM nunca derruba a Ana (o nó HTTP no n8n não bloqueia o fluxo dela; webhook global independente do webhook dela). `pg_dump` diário do Postgres para o R2 e backup da sessão da Evolution (já existente).
- **Observabilidade**: log por evento de webhook e por sync (latência, erro); tela de saúde para o superadmin.
- **Qualidade**: TypeScript strict; lint, typecheck, testes unitários (Vitest) e um e2e de fumaça (Playwright) rodando em CI a cada PR; migrations versionadas e só aditivas.
- **Idioma e fuso**: pt-BR; horários exibidos no fuso da organização.

## Abordagens consideradas

| | A. App próprio (monorepo TypeScript) + Evolution **(escolhida)** | B. Montar sobre Chatwoot (caixa pronta) + kanban/dashboards próprios | C. Fork de CRM open source (Twenty, Krayin) + WhatsApp |
|---|---|---|---|
| Caixa WhatsApp | construir (2–3 dias) | pronta no dia 1 | construir |
| Multi-tenant / private label | nativo, desenhado desde o início | difícil (duas UIs, Rails, marca do Chatwoot) | difícil |
| Agentes nativos (fase 2) | agente é um usuário do sistema | bot externo via `agent_bot` | adaptar modelo alheio |
| Modelo de dados | nosso, enxuto | dois modelos para manter sincronizados | alheio, curva alta |
| Risco em 8 dias | médio: muito a construir, mas tudo conhecido | baixo na caixa, alto na integração e no acabamento | alto |

Escolhida **A** porque o produto final é uma plataforma própria (private label, agentes nativos); B e C aceleram a semana 1 e cobram juros a partir da fase 2.

**WhatsApp**: Evolution API (QR) porque o cliente usa WhatsApp comum e a Ana já roda nela; Cloud API oficial entra depois para parceiros que precisarem de disparos ou coexistência oficial.

**Hospedagem**: VPS própria na Hetzner com Docker Compose + Caddy, tudo (web, API, worker, Postgres, Redis) no mesmo servidor: latência zero entre app e banco, custo fixo, dados sob controle da I.Ara e nenhum serviço gerenciado no caminho. Vercel + banco gerenciado foi descartado junto com o Supabase; Railway/Fly ficam como saída se administrar o servidor pesar.

## Decisões tomadas

- 2026-12-02: produto é SaaS multi-tenant vendido a clientes e revendido em private label; papéis `superadmin` / `admin` / `usuario`; parceiro entra depois.
- 2026-12-02: v1 = CRM base para a Be essence (acesso, conexão, caixa, contatos, funil, espelho da Ana, agenda, dashboards). Agente SDR nativo é fase 2.
- 2026-12-02: atribuição de conversa é marcação; todo o time vê tudo.
- 2026-12-02: Ana continua no n8n. Nada muda no fluxo da Ana sem ok explícito do Matheus na hora. *(Revisado em 2026-12-03: o CRM deixa de só observar — o n8n passa a chamar a API do CRM; ver abaixo.)*
- 2026-12-02: agenda própria no CRM com envio para o Google Calendar (uma direção); Tua Agenda fora.
- 2026-12-02: web responsiva instalável (PWA); sem app nativo.
- 2026-12-02: **sem Supabase** (decisão do Matheus). Stack escolhida (opção 1 de 3): monorepo TypeScript — Vite/React + Fastify + Drizzle/Postgres + BullMQ/Redis + Better Auth + R2 + Resend, em Docker Compose + Caddy numa VPS Hetzner dedicada (ver Stack).
- 2026-12-03: a Ana em n8n é o **módulo IA**, opcional (API aberta a partir do Profissional; ver linha abaixo); na Be essence a IA atende como SDR e passa o bastão ao humano. A caixa da v1 responde **depois do handoff**. Ligação **n8n → API do CRM** (nó HTTP aditivo no workflow da Ana, testado em cópia antes); nada é lido nem escrito no banco da Ana em operação (só uma leitura única opcional para a carga inicial). Substitui o espelho por leitura do Postgres da v0.2.
- 2026-12-03: **corte da v1** (inegociável): acesso, conexão, caixa, contatos, funis (admin cria e edita, com limite por plano), módulo IA (Ana via API), agenda própria **com Google Calendar**, painel geral (cartões, funil, leads por dia, IA × equipe, agendamentos) + relatórios, planos definidos pelo superadmin. Para a v1.1: verificação do app Google e sync de mão dupla, Web Push, "Assumir conversa", campos personalizados, dashboards completos, cobrança.
- 2026-12-03: **planos** Essencial / Profissional / Premium (nomes provisórios) com limites de pipelines, usuários e conexões; a **API de agentes** é liberada **a partir do Profissional** (correção do Matheus em 2026-12-03: "a conexão de API tem que ser liberada para quem utilizar o plano a partir do intermediário"); o **módulo IA da I.Ara** (catálogo de agentes, skills) é só Premium. Sem cobrança na v1: o superadmin define o plano. **Be essence = Premium** liberado. Números calibrados pela pesquisa de mercado (`reports/Planos e limites de CRMs concorrentes.md`).
- 2026-12-03: *(escolha do construtor)* card automático em nova conversa é de **todos os planos**; o que o Matheus reservou ao Premium é a automação do funil pela IA. Corrigir se o gating valer também para o card automático (é uma flag).
- 2026-12-03: a **primeira página** depois do login é o **Painel geral** com vários dashboards (padrão HubSpot/Kommo); a tela de gráficos detalhados passa a se chamar **Relatórios**. Decisão do Matheus ao ver o layout.
- 2026-12-03: **sem faixa de preço na SPEC** nem no produto até o benchmark do Matheus; só os limites dos planos ficam definidos.
- 2026-12-03: aviso com som e badge com o app aberto na v1; Web Push na v1.1.
- 2026-12-03: instância de teste `nexo-dev` na Evolution atual, pareada com o WhatsApp do Matheus (51 99623-3390).
- 2026-12-03: contas Google podem ser Gmail pessoal ou Workspace → app OAuth externo, **em produção sem verificação na v1** (tela de aviso, limite de 100 usuários, tokens não expiram); verificação na v1.1 com o domínio próprio. Google Calendar entra na v1 por decisão do Matheus.
- 2026-12-03: hostname `crm.iaraautomacoes.com.br` até a compra do domínio definitivo (após a v1.1).
- 2026-12-02: o código fica **fora do OneDrive** (`C:\dev\<nome>`), porque `node_modules` e `.git` sincronizados pelo OneDrive travam e corrompem; esta pasta guarda um atalho/README.

## Pendências do Matheus (bloqueiam fatias específicas)

1. **Nome do produto** (sugestões no chat) — bloqueia só textos e repositório; "Nexo" é provisório.
2. **Ok para configurar o webhook global na Evolution** da VPS, no momento da fatia de conexão (reinício rápido do serviço; sessão não cai).
3. **Ok para alterar o workflow da Ana** (`40qdXGZaPwFinIZx`): primeiro numa cópia (07/12), depois em produção (09/12), com o Matheus junto; acesso de edição ao n8n da I.Ara. Opcional: usuário só leitura no Postgres da Ana para a carga inicial.
4. **Google Cloud** (08/12, ~20 min com o Matheus logado na conta Google da I.Ara): criar projeto, ativar a Google Calendar API, tela de consentimento **externa** com os escopos de calendário, **publicar em produção** (aceitar o aviso "precisa de verificação"), verificar `iaraautomacoes.com.br` no Search Console (registro TXT na Cloudflare), criar o cliente OAuth web com o redirect que eu passar. Eu mando o roteiro clicável no dia. Política de privacidade e verificação: v1.1.
5. **Infra**: VPS nova na Hetzner para o produto (sugestão: CPX31, 4 vCPU / 8 GB, mesma localização da atual, rede privada entre as duas) — ou decidir usar a VPS atual; conta Cloudflare R2; conta Resend com domínio verificado.
6. **Hostname confirmado: `crm.iaraautomacoes.com.br`** — criar o registro A na Cloudflare (nuvem cinza, "somente DNS") apontando para a VPS nova no 1º dia. A troca para o domínio definitivo (após a v1.1) está prevista no roadmap.
7. ~~**Docker Desktop**~~ **Resolvido em 03/12**: WSL 2 (3.0.5) + Docker Desktop 29.10 instalados e testados (`hello-world` ok); `C:\Users\Matheus\.wslconfig` limita o WSL a 3 GB / 2 CPUs. Abrir o Docker Desktop só quando for desenvolver.
8. **Instância de teste `nexo-dev`**: ler o QR com o WhatsApp do Matheus quando eu pedir (fica pareado como "aparelho conectado"; dá para desparear a qualquer hora; não será usado para disparos).
9. **Planos**: validar nomes e limites da seção "Planos e limites" (proposta vinda da pesquisa) e fazer o benchmark de preços (fora da SPEC). Não bloqueia código: é configuração.

## O que fica a critério de quem constrói

- Estrutura de pastas, nomes de componentes, biblioteca de kanban (drag & drop) e de calendário, estratégia de cache/queries.
- Detalhe das policies de RLS, índices, views/funções de agregação dos dashboards.
- Formato interno do payload normalizado de mensagem e do mapa de tipos de mídia da Evolution.
- Mecanismo de fila/reprocessamento dos eventos (tabela + cron é suficiente na v1).
- Formato detalhado da API de agentes (campos opcionais, versionamento), biblioteca de calendário, estratégia de leitura do Google (polling com `syncToken` na v1; push depois), implementação do OAuth (Better Auth ou fluxo próprio).
- Visual: paleta, tipografia e densidade, desde que atenda "limpo, denso, sem cara de template" e funcione a 360 px.
