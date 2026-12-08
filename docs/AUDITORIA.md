# Auditoria do Nexo CRM

**Data:** 08/12/2026, sobre o ramo `v1` (commit `9ff290a`), dois dias antes do go-live.
**Como foi feita:** quatro revisões em paralelo:
- mapa e stack;
- segurança;
- os 10 trechos mais arriscados;
- cobertura de testes.

Ninguém alterou código e nenhum teste foi rodado. Os caminhos são relativos à raiz do repositório.

> **Atualização de 08/12/2026: onda 1 de segurança resolvida** (plano `docs/superpowers/plans/2026-12-08-seguranca-urgente.md`).
> - Item 1, queda sem login: resolvido (`6fb319a`, `1159625`).
> - Item 2, superadmin sem segundo fator: resolvido (`4c03261`, `1c8b7d7`, `d694db9`).
> - Item 8, API de agentes: limite de taxa, valores simples em `campos` e só o evento validado gravado (`616def4`). Falta a cota diária, o índice por `event_id` e o `<=` da Ana.
> - Item 9, segredos, log e backup: resolvido (`20d8123`, `2d91115`, `8ad582f`).
> - Item 10, bloqueio de moldura no navegador: resolvido (`1159625`). O segredo do webhook por conexão fica para a onda 2.
> - Fora do top 10, também resolvidos: papel de membro desconhecido não vira admin (`9281dd0`) e limite do plano sob trava em pedidos simultâneos (`5ad90aa`).

## 1. Notas

| Área | Nota | Por quê |
|---|---|---|
| Arquitetura | 7 | A base multi-empresa é sólida: RLS forçado e conferido na subida, evento bruto com reprocessamento, efeitos depois do commit, idempotência por id de mensagem. Mas as regras centrais (identidade do contato, card automático único) não estão no banco, o tempo real não tem controle de vazão e a policy de RLS anula os índices por organização. |
| Qualidade | 8 | Código consistente, tipado, comentado com o porquê e testado nos casos de borda conhecidos. Sobram padrões que testes sequenciais não pegam: consultar e depois inserir, ler e regravar sem trava, casar eco por texto. |
| Segurança | 7 | Nenhuma falha crítica. Não há acesso entre empresas, injeção SQL, XSS nem segredo no git. Mas há três problemas sérios: um pedido sem login derruba o serviço, a senha única do superadmin (sem segundo fator) abre todas as clínicas, e segredos e backups estão concentrados e sem cifra. |
| Testes | 7 | 436 testes, amplos e profundos, com RLS testado na estrutura e corridas do worker cobertas. Os buracos estão nos casos negativos de segurança: sessão em organização alheia, superadmin sem teste de acesso negado, metade das rotas de admin sem teste com membro comum, chave revogada só testada fora do HTTP. O e2e principal roda contra um mock da API escrito à mão. |
| DX (rodar e mexer) | 7 | `pnpm dev` com Postgres e Redis no Docker sobe tudo, e lint, typecheck e CI estão em ordem. Os testes, porém, dividem um banco local e precisam rodar um por vez. O mock da API (`apps/web/src/mocks/router.ts`, 1.602 linhas) é mantido à mão junto da API real. Não há medição de cobertura. |

## 2. Os seus 5 focos

1. **Dados bancários dos usuários da Nexo:** não existem no sistema. Não há tabela, rota, dependência nem variável de cartão, conta ou PIX.
   - **Ressalva:** pacientes podem mandar comprovante de PIX ou foto de cartão pelo WhatsApp. Isso fica nas mensagens, no evento bruto, no armazenamento e no backup.
2. **Acesso ao Stripe ou outro meio de pagamento por bug:** não há integração hoje. O cuidado com segredos é bom: `.env` fora do git, nenhum segredo no front e erro 500 sem detalhe.
   - **Problema:** o `.env` inteiro vai para todos os serviços. Uma chave de pagamento adicionada hoje herdaria essa exposição.
   - **Pré-requisitos antes de cobrar:**
     - checkout hospedado, sem número de cartão no Nexo;
     - webhook do provedor com assinatura conferida;
     - plano mudando só por webhook verificado;
     - variáveis separadas por serviço.
3. **IA para conseguir logins ou usuários ilimitados:** impossível pelo caminho da IA. A chave do agente só cria ou atualiza leads da própria organização. Ela não cria usuário, convite ou membro, não muda plano e não lê nada.
   - **Risco que sobra:** um paciente que manipula a Ana pode mexer no próprio card. Se o n8n deixar a IA escrever o telefone, pode mexer no card de outro paciente da mesma clínica.
   - **Regra no n8n:** o telefone vem sempre do remetente do WhatsApp, nunca do texto gerado pela IA.
4. **Tomada de conta por bug:** a base é sólida.
   - O que já protege:
     - lista fechada de rotas de login;
     - cadastro só com convite;
     - redefinição de senha derruba as sessões;
     - cookies seguros;
     - nenhum IDOR encontrado.
   - O que falta: segundo fator do superadmin, sessão mais curta, tokens fora do log, CSP com bloqueio de iframe e checagem de origem.
5. **Brechas da IA para extrair dados:** a IA não lê nada do CRM, e a chave é revogável e guardada só como hash.
   - Dados que saem para terceiros: Google Agenda do profissional (nome, telefone, procedimento), Evolution (todas as mensagens), Resend (nome e e-mail) e R2 (mídia e backup sem cifra).
   - Para a LGPD falta: apagar ou exportar contato, e tempo de guarda dos dados brutos.

## 3. Top 10 problemas (do mais grave ao menos)

1. **[ALTO] Qualquer pessoa, sem login, derruba o Nexo para todos os clientes.** ✅ Resolvido em `6fb319a` e `1159625`.
   - **Onde:** `apps/api/src/routes/webhooks/evolution.ts:29` e `:33`, `apps/api/src/app.ts:76`, `infra/caddy/Caddyfile`.
   - **Problema:** o webhook aceita corpo de 64 MB e o lê e converte antes de conferir o segredo, e o Caddy não limita o tamanho. Algumas dezenas de envios grandes estouram a memória da API.
   - **Correção:** conferir o segredo antes de ler o corpo (hook `onRequest`) e limitar o corpo no Caddy.
2. **[ALTO] Superadmin entra só com senha, sem segundo fator, com sessão de 30 dias.** ✅ Resolvido em `4c03261`, `1c8b7d7` e `d694db9`: app autenticador obrigatório, 10 códigos reserva, sessão de 12 h e auditoria das escritas dentro da organização.
   - **Onde:** `apps/api/src/auth.ts:56`, `apps/api/src/routes/superadmin/organizations.ts:137-153`.
   - **Problema:** com a senha vazada, o atacante "entra como" qualquer organização e lê pacientes, conversas e agenda de todas. A auditoria registra só a entrada.
   - **Correção:** segundo fator obrigatório (plugin `twoFactor` do Better Auth), sessão curta para o superadmin e auditoria das ações feitas dentro da organização.
3. **[ALTO] Card automático duplicado por corrida.**
   - **Onde:** `packages/db/src/pipelines.ts:151-176`, `apps/worker/src/agent/apply-lead-event.ts:138-172`, `apps/worker/src/index.ts:79-101`, `apps/api/src/routes/org/deals.ts:214-237` (PATCH que troca de funil).
   - **Problema:** o card automático do WhatsApp e o card da Ana nascem em filas paralelas e fazem "consulta e depois insere". Os dois podem criar um card no mesmo funil. A Ana passa a mexer só no mais novo e o outro fica parado em "Novo".
   - **Correção:** trava no banco só para cards criados pelo sistema (`origin` auto ou agente), com `onConflictDoNothing` e releitura do card.
   - **Decisão do Matheus:** o card manual repetido continua permitido, com aviso.
4. **[ALTO] Contato duplicado quando o primeiro contato chega sem número (@lid).**
   - **Onde:** `apps/worker/src/messages/ingest.ts:28-33` e `:72-90`, `apps/worker/src/agent/apply-lead-event.ts:106-119`.
   - **Problema:** o contato que nasceu só com @lid nunca é achado quando a pessoa volta com o número. Nascem dois contatos, duas conversas e dois cards, e a conversa antiga fica para sempre em "Aguardando".
   - **Correção:** gravar o número no contato @lid existente, fazer a Ana procurar também pelo @lid e criar uma rotina de mesclagem para o que já duplicou.
5. **[ALTO] Documento enviado pela caixa pode chegar duas vezes ao paciente.**
   - **Onde:** `apps/worker/src/messages/outgoing.ts:72-87`, `apps/worker/src/evolution/normalize-message.ts:105`, `apps/api/src/inbox/deliver.ts:183-199`, `packages/evolution/src/client.ts:41`.
   - **Problema:** o eco é casado por texto, e documento sem legenda nunca casa. O envio de mídia tem só 15 s de limite: o PDF aparece como "falhou" e "enviado pela Ana" ao mesmo tempo, e o "Tentar de novo" manda em dobro.
   - **Correção:** casar também pelo nome do arquivo, tratar o conflito (código de erro 23505 do Postgres) como enviado e dar 60 a 120 s ao envio de mídia.
6. **[ALTO] Uma rajada de eventos em tempo real trava a API.**
   - **Onde:** `apps/web/src/lib/realtime.ts:99-139`, `apps/api/src/routes/org/dashboard.ts:43-101`, `packages/db/src/client.ts:15`.
   - **Problema:** cada evento recarrega Painel e funil em todas as telas, sem juntar pedidos. Numa carga ou numa fila drenando, as 10 conexões do banco ficam presas e o webhook espera sem fim.
   - **Correção:** juntar as recargas a cada 1 a 2 s, tirar o Painel do `deal.moved` e pôr limite de tempo nas conexões e consultas.
7. **[ALTO] O funil corta em 2.000 cards sem avisar, e a contagem e a soma saem erradas.**
   - **Onde:** `apps/api/src/routes/org/deals.ts:24` e `:122-130`, `apps/web/src/routes/_app/funil.tsx:171-182`.
   - **Problema:** cards fechados nunca saem do quadro, então o teto chega em semanas.
   - **Correção (decidida):** cada coluna carrega aos poucos, com o total real no topo.
8. **[MÉDIO] API de agentes sem limite de taxa nem cota, grava o corpo bruto e aceita objetos em `campos`.** ◐ Em parte, em `616def4`: 120 eventos/min por agente, valores simples em `campos` e só o evento validado gravado. Falta a cota diária e o índice.
   - **Onde:** `apps/api/src/routes/v1/agent-leads.ts:55`, `:63-81` e `:112-123`, `packages/shared/src/agent-api.ts:45`, `apps/worker/src/agent/apply-lead-event.ts:53-69` (busca por `event_id` sem índice).
   - **Problema:** com a chave vazada, milhares de eventos por minuto enchem a fila compartilhada por todos os clientes. Um objeto em `campos` quebra o painel do card.
   - **Correção:** limite por chave (por exemplo 60/min) e cota diária, só valores simples em `campos`, gravar só o evento validado e criar o índice.
   - **Relacionado:** evento da Ana com `atualizado_em` igual ao anterior é descartado em silêncio (`apply-lead-event.ts:145`, trocar `<=` por `<`). Um handoff pode se perder e travar a conversa em "Ana está atendendo".
9. **[MÉDIO] Segredos, logs e backup expostos demais.** ✅ Resolvido: log e `RESEND_API_KEY` em `20d8123`; dump cifrado com `age` em `2d91115`; variáveis por serviço, papel `nexo_backup` só de leitura e bucket próprio em `8ad582f`.
   - **Onde:** `docker-compose.prod.yml:17` e `:101`, `infra/backup/backup.sh:21` e `:28`, `apps/api/src/logger.ts:4` e `:25`, `apps/api/src/lib/mail.ts:18-20`.
   - **Problemas:**
     - O `.env` inteiro, inclusive a senha do superusuário do Postgres, vai para api, worker e backup.
     - O dump diário sai sem cifra, no mesmo bucket e com as mesmas credenciais da mídia.
     - Token de redefinição de senha, id de convite e URLs assinadas vão para o log. Sem a chave do Resend em produção, o e-mail inteiro também.
   - **Correção:**
     - um arquivo de variáveis por serviço;
     - dump cifrado num bucket separado, com token só de escrita;
     - apagar esses caminhos do log;
     - exigir `RESEND_API_KEY` em produção.
10. **[MÉDIO] Mensagem falsa pode ser injetada pelo webhook, e falta proteção básica no navegador.** ◐ Em parte: `frame-ancestors 'none'`, `X-Frame-Options` e `Permissions-Policy` no Caddy em `1159625`. O segredo por conexão e a CSP completa ficam para a onda 2.
    - **Onde:** `apps/api/src/routes/webhooks/evolution.ts:60`, `apps/api/src/routes/superadmin/connections.ts:101`, `infra/caddy/Caddyfile:6-11`.
    - **Problema no webhook:** o segredo é um só para todos os clientes e a apikey da instância é opcional. Quem obtiver o segredo forja mensagens na caixa de qualquer clínica.
    - **Problema no navegador:** sem CSP e sem bloqueio de iframe, outro site consegue enganar o admin a clicar em ações dentro do Nexo (clickjacking).
    - **Correção:** segredo por conexão e apikey obrigatória quando cadastrada. CSP com `frame-ancestors 'none'`, `X-Frame-Options` e `Permissions-Policy` no Caddy.

### Outros achados (fora do top 10)

- **Desempenho:** a policy de RLS com `OR` impede o uso dos índices por organização, então o cliente 5 deixa a caixa do cliente 1 mais lenta (`packages/db/drizzle/0003_rls.sql:14-20`). Somar o filtro de organização explícito e confirmar com EXPLAIN.
- **Ordem de envio:** envios da caixa não seguem fila por conversa. O texto pode chegar antes do PDF (`apps/api/src/routes/org/conversations.ts:247-250`).
- **Trava entre API e worker:**
  - os dois mexem no mesmo card sem trava, em ordem invertida, o que pode causar deadlock ou perder um campo (`deals.ts:207`, `:249-262`, `apply-lead-event.ts:138-149`, `:192-203`);
  - usar `for update` e mesclar `fields` no SQL.
- **Google Agenda:**
  - dado de saúde vai para o calendário pessoal do profissional e continua indo depois que ele é desativado (`apps/worker/src/google/sync-appointment.ts:89-98`, `apps/api/src/routes/org/members.ts:201-212`);
  - enviar o mínimo, com visibilidade privada, e revogar o vínculo ao desativar o membro;
  - títulos de eventos pessoais aparecem para a clínica: mostrar só "Ocupado".
- **WebSocket:** não confere a origem e não fecha ao desativar o membro (`apps/api/src/realtime/ws.ts:9-20`).
- **CSRF:** as rotas próprias dependem só do SameSite. Falta recusar escrita com origem diferente.
- **Sessão:** 30 dias para todos num PWA usado em computador compartilhado da recepção. Falta "sair de todos os dispositivos".
- **Dados brutos:** `webhook_events` guarda o corpo bruto para sempre, com base64 da mídia e apikey em texto (`evolution.ts:80`).
- **Transações:** `Promise.all` dentro de transação quebra no pg 9 (`apps/api/src/deals/present.ts:31`, `contacts/list.ts:72`, `pipelines/present.ts:9`, `agenda/present.ts:22`, `apply-lead-event.ts:280`).
- **Infraestrutura e dependências:**
  - Redis sem senha (só na rede interna);
  - deploy aceita qualquer branch;
  - actions fixadas por tag e não por SHA;
  - `esbuild` antigo só em desenvolvimento.
- **Testes que faltam:**
  - sessão apontando para organização onde o membro está inativo;
  - 401 e 403 nas rotas de superadmin;
  - membro comum nas 8 rotas de admin sem teste;
  - chave revogada e de outra organização pelo HTTP;
  - admin de A mexendo em membro ou convite de B;
  - e2e real com membro comum e segunda empresa.

## 4. Plano de ataque

### Onda 1: urgente (antes do go-live de 10/12)

1. ✅ Webhook: conferir o segredo antes de ler o corpo e limitar o corpo no Caddy (item 1).
2. ✅ Segundo fator obrigatório e sessão curta para o superadmin (item 2).
3. Card automático único por corrida (item 3) e contato @lid unificado (item 4).
4. Eco de documento e limite de tempo do envio de mídia (item 5).
5. Evento da Ana com o mesmo `atualizado_em` (`<=` para `<`). ✅ Limite de taxa e valores simples em `campos` na API de agentes (item 8).
6. ✅ Bloqueio de iframe no Caddy e variáveis separadas por serviço (itens 9 e 10). A CSP completa foi para a onda 2.
7. ✅ Tokens fora do log e `RESEND_API_KEY` obrigatório em produção.

### Onda 2: importante (este mês)

- Tempo real com vazão controlada e limites de tempo no banco (item 6).
- Funil paginado por coluna (item 7).
- Segredo do webhook por conexão e apikey obrigatória.
- ✅ Backup cifrado em bucket separado (adiantado para a onda 1).
- CSP completa, primeiro em modo só-relatório.
- Segundo fator para quem não é superadmin.
- Filtro de organização explícito nas consultas mais usadas.
- Fila de envio por conversa.
- Trava no card entre API e worker.
- Google: envio mínimo, vínculo revogado ao desativar membro, eventos pessoais como "Ocupado".
- WebSocket fechando ao desativar membro e checando a origem; CSRF por origem.
- Testes negativos de segurança (ver "Outros achados").
- LGPD: apagar e exportar contato, e tempo de guarda de `webhook_events`.

### Onda 3: melhoria contínua

- Tirar `Promise.all` de dentro das transações e ligar `--throw-deprecation` no CI.
- Sessão por inatividade para todos e "sair de todos os dispositivos".
- Medir cobertura (`vitest --coverage`) e `pnpm audit` no CI.
- Actions fixadas por SHA, deploy só de `main`, senha no Redis.
- `Content-Disposition: attachment` nas URLs assinadas do R2 fora de imagem, áudio e vídeo.
- Reduzir a dependência do mock manual da API no e2e, levando mais cenários para o e2e real.
- Antes de qualquer cobrança: os pré-requisitos do foco 2.
