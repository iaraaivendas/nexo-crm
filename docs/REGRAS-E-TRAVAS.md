# Regras de negócio e travas do Nexo CRM

Este documento junta, num lugar só, as regras do Nexo: o que o sistema deixa fazer e o que ele impede (as "travas"). Nada aqui foi inventado: cada regra saiu dos documentos do projeto (SPEC, decisões da v1, plano, auditoria, integração com o n8n e operação) ou do próprio código. Cada assunto tem uma tabela de três colunas. **Regra** diz a regra em uma frase. **Onde é garantida** aponta o arquivo e a linha, para o time técnico conferir; você pode pular essa coluna. **Situação** diz se a regra está de pé. ✅ quer dizer que o servidor aplica a regra, e ninguém passa por cima dela, nem mexendo no navegador. ⚠️ quer dizer que a regra só existe na tela, e quem chamar o sistema por fora consegue burlar, ou que ela só existe "no combinado", um processo que depende de alguém seguir. ❌ quer dizer que a regra está prevista nos documentos, mas ainda não existe no sistema. O que parece necessário e não está escrito em lugar nenhum não entrou nas tabelas: está na última seção, "Faltando ou precisa de decisão do Matheus", do mais grave ao menos grave.

Levantamento feito em 14/12/2026 sobre o código no commit `e1c6f67`. Os caminhos são relativos à pasta do projeto (`C:\dev\nexo`).

Palavras usadas aqui:

- **Admin**: o dono da clínica e quem ele promover. No código, o papel `admin`.
- **Usuário**: o resto da equipe. No código, o papel `usuario`.
- **Superadmin**: a equipe da I.Ara que opera a plataforma. Não é membro das clínicas.
- **Ana**: o agente de IA, que roda no n8n e fala com o Nexo pela API de agentes.
- **Card**: o lead no funil. **Conexão**: um número de WhatsApp ligado pela Evolution.

---

## 1. Acesso e papéis (admin, gestor, vendedor, superadmin)

Hoje existem só dois papéis dentro de uma clínica, admin e usuário, mais o superadmin da plataforma. Os papéis "gestor" e "vendedor" **não existem** no sistema: a documentação deixa os dois para uma conversa futura sobre papéis (`docs/redesign/mega-prompt-interface.md:186`). Por isso eles aparecem só na seção final.

| Regra | Onde é garantida | Situação |
|---|---|---|
| Dentro da clínica existem só dois papéis: admin e usuário. | `apps/api/src/auth.ts:15-27`; `docs/SPEC.md:29-33` | ✅ |
| Papel desconhecido vale como usuário, que é o papel com menos poder. | `apps/api/src/plugins/auth.ts:128-130` | ✅ |
| Só o admin muda nome, fuso e logo da clínica. | `apps/api/src/routes/org/organization.ts:76-94`, `:110-127` | ✅ |
| Só o admin convida, muda o papel, desativa ou reativa membros e cancela convites. | `apps/api/src/routes/org/members.ts:109`, `:123`, `:185`, `:237-256` | ✅ |
| O admin não pode desativar nem rebaixar a si mesmo, para a clínica nunca ficar sem dono. | `apps/api/src/routes/org/members.ts:195-197`; `docs/decisoes-v1.md` (Tarefa 8) | ✅ |
| Qualquer membro vê a lista de membros da clínica. | `apps/api/src/routes/org/members.ts:107` | ✅ |
| Só o admin cria, edita e arquiva funis e etapas. | `apps/api/src/routes/org/pipelines.ts:50` | ✅ |
| Só o admin cadastra e edita os locais de atendimento. | `apps/api/src/routes/org/locations.ts:39` | ✅ |
| Só o admin liga o WhatsApp e lê o QR code. | `apps/api/src/routes/org/connections.ts:77-82` | ✅ |
| Só o admin vê a lista de agentes de IA da clínica. | `apps/api/src/routes/org/agents.ts:8` | ✅ |
| Qualquer membro cria e edita contatos, cards e agendamentos e envia mensagens. Não existe "só os meus". | `apps/api/src/routes/org/contacts.ts`, `deals.ts`, `appointments.ts`, `conversations.ts` (nenhuma exige papel); `docs/SPEC.md:202`, `:309` | ✅ |
| Atribuir conversa ou card a alguém é só um marcador: a equipe inteira continua vendo tudo. | `docs/SPEC.md:309`; `apps/api/src/routes/org/conversations.ts:116-128` | ✅ |
| O painel de números (dashboard) é aberto a qualquer membro. | `apps/api/src/routes/org/dashboard.ts:23`; `docs/decisoes-v1.md` (Tarefa 30) | ✅ |
| Membro desativado não entra mais na clínica. | `apps/api/src/plugins/auth.ts:104-116` | ✅ |
| As seções de configuração do admin somem da tela do usuário. Esconder é só visual; o que importa, alterar, está travado no servidor nas linhas acima. | `apps/web/src/routes/_app/configuracoes.tsx:18-20`; `apps/web/src/components/config/sections.ts:3-9` | ⚠️ |
| O superadmin não é membro das clínicas; entra nelas pelo painel da plataforma. | `docs/decisoes-v1.md` (Tarefa 7); `apps/api/src/plugins/auth.ts:116` | ✅ |
| O superadmin só entra numa clínica e no painel da plataforma com o segundo fator (2FA) ativo. | `apps/api/src/plugins/superadmin.ts:4-10`; `apps/api/src/plugins/auth.ts:116`; tela: `apps/web/src/routes/_app.tsx:12`, `:19` | ✅ |
| Dentro de uma clínica o superadmin age como admin, e toda alteração dele fica registrada na auditoria. | `apps/api/src/plugins/auth.ts:128-130`; `apps/api/src/plugins/org-context.ts:43-55`; `apps/api/src/routes/superadmin/organizations.ts:137-153` | ✅ |
| Só o superadmin cria clínicas, muda plano e limites, cria agentes e chaves, cadastra conexões e reprocessa eventos. | `apps/api/src/routes/superadmin/organizations.ts:48`, `agents.ts:44`, `connections.ts:30`, `health.ts:16` | ✅ |

## 2. Multiempresa (isolamento de dados)

| Regra | Onde é garantida | Situação |
|---|---|---|
| A clínica ativa vem sempre da sessão de quem está logado, nunca de um código enviado pela tela. | `apps/api/src/plugins/auth.ts:92-132`; `apps/api/src/plugins/org-context.ts:15-26`; `docs/SPEC.md:282` | ✅ |
| Quem não pertence a nenhuma clínica ativa é barrado ("sem organização", 403). | `apps/api/src/plugins/org-context.ts:15-26` | ✅ |
| Quem é membro de várias clínicas entra na mais recente em que está ativo. | `apps/api/src/auth.ts:59-70`; `docs/decisoes-v1.md` (Tarefa 6) | ✅ |
| O banco separa os dados por clínica (RLS forçado) em 15 tabelas: contatos, conexões, eventos do webhook, conversas, mensagens, linha do tempo, agentes, funis, etapas, cards, chaves de API, locais, agendamentos e as duas do Google. | `packages/db/drizzle/0003_rls.sql:4-22`; `packages/db/src/with-org.ts:10-16` | ✅ |
| O servidor se recusa a ligar se o usuário do banco puder pular essa separação. | `packages/db/src/role-guard.ts:8-18`; `apps/api/src/server.ts:12` | ✅ |
| Dado de outra clínica responde "não encontrado" (404), sem revelar que ele existe. | `docs/PLANO.md:19`; exemplo em `apps/api/src/routes/org/contacts.ts:68-76` | ✅ |
| Só rotinas do superadmin passam por cima da separação, e sempre de forma explícita. | `packages/db/src/with-org.ts:19-24` | ✅ |
| Membros, convites e auditoria são separados por clínica só pelo filtro do código; essas tabelas não têm a segunda trava do banco. | `apps/api/src/routes/org/members.ts`; `packages/db/drizzle/0003_rls.sql` (não estão na lista) | ✅ |
| O tempo real (atualização na tela sem recarregar) só entrega eventos da clínica ativa. | `apps/api/src/realtime/ws.ts:9-21` | ✅ |
| Arquivos de mídia ficam numa pasta por clínica, e o link de acesso expira em 15 minutos. | `packages/storage/src/types.ts:10`, `:13-14` | ✅ |

## 3. Planos e limites

Limites de cada plano (`packages/shared/src/plans.ts:31-56`, `docs/SPEC.md:39-48`):

| | Essencial | Profissional | Premium |
|---|---|---|---|
| Funis | 2 | 5 | ilimitado (teto técnico de 30) |
| Etapas por funil | 12 | 20 | 30 |
| Usuários | 2 | 5 | 10 |
| Números de WhatsApp | 1 | 3 | 5 |
| API de agentes (Ana) | não | sim | sim |
| Módulo IA da I.Ara | não | não | sim |

| Regra | Onde é garantida | Situação |
|---|---|---|
| Só o superadmin muda o plano e os limites; a clínica não altera o próprio plano. | `apps/api/src/auth.ts:130-141`; `apps/api/src/routes/org/organization.ts:111`; `apps/api/src/routes/superadmin/organizations.ts:117-135` | ✅ |
| O superadmin pode dar a uma clínica limites diferentes dos do plano. | `apps/api/src/routes/superadmin/organizations.ts:15-24`; `packages/shared/src/plans.ts:58` | ✅ |
| Limite atingido: a API recusa com "limite do plano" (403) e a tela mostra "Disponível no plano X". | `apps/api/src/lib/errors.ts:19-23`; `docs/SPEC.md:55` | ✅ |
| Nenhum preço aparece no produto. | `CLAUDE.md:49`; `docs/SPEC.md:50`; `apps/web/src/components/plan-limit-dialog.tsx:17` | ⚠️ |
| Vaga de usuário conta membros ativos e convites ainda válidos. | `apps/api/src/routes/org/members.ts:24-43` | ✅ |
| Convite além do limite de usuários é recusado, mesmo com dois cliques ao mesmo tempo. | `apps/api/src/routes/org/members.ts:132`, `:152-155`; `apps/api/src/lib/plan-guard.ts:11-19` | ✅ |
| Reativar membro também respeita o limite de usuários. | `apps/api/src/routes/org/members.ts:200-206` | ✅ |
| Criar ou desarquivar funil respeita o limite de funis, também contra cliques simultâneos. | `apps/api/src/routes/org/pipelines.ts:73-74`, `:105-108` | ✅ |
| O número de etapas de um funil respeita o limite do plano. | `apps/api/src/routes/org/pipelines.ts:138` | ✅ |
| Mesmo o plano "ilimitado" tem teto técnico de 30 funis. | `packages/shared/src/plans.ts:23` | ✅ |
| Cadastrar número de WhatsApp respeita o limite de conexões. | `apps/api/src/routes/superadmin/connections.ts:76-82` | ✅ |
| Rebaixar o plano não apaga nada: funis além do limite ficam só leitura (dá para ver e arquivar, não editar nem criar card). | `docs/SPEC.md:56`; `packages/db/src/pipelines.ts:59-72`; `apps/api/src/routes/org/pipelines.ts:93-94`, `:134`, `:226-236`; `apps/api/src/routes/org/deals.ts:150`, `:209-213` | ✅ |
| Números de WhatsApp além do limite ficam só leitura: não enviam mensagem. | `docs/SPEC.md:56`; `apps/api/src/routes/org/connections.ts:27-31`, `:57-63`; `apps/api/src/routes/org/conversations.ts:80-87` | ✅ |
| A API de agentes só funciona nos planos Profissional e Premium: sem ela não se cria agente, não se gera chave e a Ana é recusada. | `packages/shared/src/plans.ts:37`, `:45`, `:53`; `apps/api/src/routes/superadmin/agents.ts:99`, `:131`, `:160`; `apps/api/src/routes/v1/agent-leads.ts:114-120` | ✅ |
| Módulo IA da I.Ara só no Premium. A marca existe no cadastro do plano, mas o módulo ainda não existe e nenhuma rota a confere. | `docs/SPEC.md:48`; `packages/shared/src/plans.ts:38`, `:46`, `:54`; `apps/web/src/components/superadmin/org-form.ts:42` | ❌ |

## 4. Contatos e leads (duplicidade, @lid × número)

O WhatsApp às vezes manda a mensagem sem o número da pessoa, só com um código interno chamado **@lid**. Isso cria o risco de a mesma pessoa virar dois contatos.

| Regra | Onde é garantida | Situação |
|---|---|---|
| O telefone é padronizado ao salvar: número brasileiro ganha o 9º dígito, e número estrangeiro precisa começar com +. | `packages/shared/src/phone.ts:20`, `:25`; `apps/api/src/routes/org/contacts.ts:102-103` | ✅ |
| Um telefone só existe uma vez por clínica; ao repetir, a tela mostra o contato que já existe. | `packages/db/src/schema/contacts.ts:23`; `apps/api/src/routes/org/contacts.ts:105-109`; `apps/web/src/components/contatos/new-contact-dialog.tsx:68-70` | ✅ |
| Contato que só tem @lid também é único por clínica. | `packages/db/src/schema/contacts.ts:24-26` | ✅ |
| Se alguém já cadastrado pelo número escreve só com @lid, o @lid é gravado no contato que já existe, sem duplicar. | `apps/worker/src/messages/ingest.ts:60-66` | ✅ |
| Quem chega primeiro só com @lid e depois com o número não pode virar dois contatos. A juntada dos contatos ficou para a v1.1. | `docs/AUDITORIA.md` (item 4); `docs/decisoes-v1.md` (Tarefa 14); a Ana procura só pelo número em `apps/worker/src/agent/apply-lead-event.ts:106-108` | ❌ |
| O nome do perfil do WhatsApp ou o enviado pela Ana só troca um nome provisório, nunca o que a equipe digitou. | `apps/worker/src/messages/ingest.ts:60-66`; `apps/worker/src/agent/apply-lead-event.ts:120` | ✅ |
| Grupos, status e listas de transmissão do WhatsApp são ignorados e não viram contato. | `packages/shared/src/phone.ts:1`; `apps/worker/src/evolution/normalize-message.ts:26`, `:155` | ✅ |
| Toda edição de contato fica registrada na linha do tempo. | `apps/api/src/routes/org/contacts.ts:212-227` | ✅ |

## 5. Funil e cards (um card por lead, etapas, ganho/perdido)

| Regra | Onde é garantida | Situação |
|---|---|---|
| Cada clínica tem exatamente um funil padrão; o primeiro funil criado vira o padrão; o padrão não pode ser arquivado. | `packages/db/src/schema/pipelines.ts:31`; `apps/api/src/routes/org/pipelines.ts:75-82`, `:103`, `:112-122` | ✅ |
| Funil novo já nasce com as etapas padrão. | `packages/db/src/pipelines.ts:16-20` | ✅ |
| Todo funil tem pelo menos uma etapa e exatamente uma etapa inicial. | `apps/api/src/routes/org/pipelines.ts:137`, `:139-141` | ✅ |
| Duas etapas do mesmo funil não podem ter a mesma chave. | `apps/api/src/routes/org/pipelines.ts:147-149`; `packages/db/src/schema/pipelines.ts:54` | ✅ |
| A etapa inicial tem de ser uma etapa aberta (não pode ser ganho nem perdido). | só na tela: `apps/web/src/components/funis/stage-editor.tsx:399` | ⚠️ |
| Etapa com cards não pode ser apagada; antes é preciso mover os cards. | `apps/api/src/routes/org/pipelines.ts:173-185`; `packages/db/src/schema/pipelines.ts:79` | ✅ |
| Etapa usada pelo agente de IA não pode ser apagada nem mudar de chave. | `apps/api/src/routes/org/pipelines.ts:160-172`; `docs/SPEC.md:124`; tela: `apps/web/src/components/funis/stage-editor.tsx:378` | ✅ |
| Card só vai para uma etapa do mesmo funil. | `apps/api/src/routes/org/deals.ts:73-85` | ✅ |
| Valor do card não pode ser negativo. | `apps/api/src/routes/org/deals.ts:35`, `:43` | ✅ |
| Responsável pelo card tem de ser membro ativo. | `apps/api/src/routes/org/deals.ts:58-71` | ✅ |
| Card que entra em ganho ou perdido ganha data de fechamento; se reabre, perde a data. | `apps/api/src/routes/org/deals.ts:87` | ✅ |
| Ganho ou perdido tira a conversa da Ana e devolve para a equipe. | `apps/api/src/routes/org/deals.ts:248-254`; `docs/decisoes-v1.md` (Tarefa 19) | ✅ |
| Toda mudança de etapa fica na linha do tempo, e é ela que conta as vendas fechadas no painel. | `apps/api/src/routes/org/deals.ts:238-247`; `apps/api/src/dashboard/queries.ts:151-163` | ✅ |
| Não existe exclusão de card pela API; o card é encerrado por ganho ou perdido. | `apps/api/src/routes/org/deals.ts` (não há rota de exclusão) | ✅ |
| Card automático nasce só na primeira mensagem recebida, e só se o contato ainda não tem card. | `apps/worker/src/evolution/handlers/messages-upsert.ts:96-111`; `packages/db/src/pipelines.ts:130-188`; `docs/decisoes-v1.md` (Tarefa 19) | ✅ |
| Quem volta depois de ganho ou perdido não ganha card automático novo. | `packages/db/src/pipelines.ts:130-188`; `docs/decisoes-v1.md` (Tarefa 19) | ✅ |
| Duas mensagens chegando juntas não podem criar dois cards automáticos. Hoje o sistema confere e depois cria, sem trava, e a corrida passa. | `docs/AUDITORIA.md` (item 3); `packages/db/src/pipelines.ts:130-188` | ❌ |
| Card manual repetido para o mesmo contato é permitido, mas com aviso. Hoje é permitido sem aviso nenhum. | `docs/AUDITORIA.md` (item 3, decisão do Matheus) | ❌ |
| O funil mostra no máximo 2.000 cards. | `apps/api/src/routes/org/deals.ts:24`; `docs/decisoes-v1.md` (Tarefa 19) | ✅ |

## 6. Conversas e passagem de bastão Ana ↔ humano

| Regra | Onde é garantida | Situação |
|---|---|---|
| Existe uma conversa por contato em cada número de WhatsApp. | `packages/db/src/schema/conversations.ts:49` | ✅ |
| A Ana está atendendo quando o card está no funil do agente, numa etapa aberta, sem pedido de transferência. | `apps/worker/src/agent/apply-lead-event.ts:251-256`; `docs/SPEC.md:95` | ✅ |
| Enquanto a Ana atende, ninguém envia pela caixa do CRM: o campo de texto fica travado e o servidor recusa (409). | `apps/api/src/routes/org/conversations.ts:233`, `:264`; tela: `apps/web/src/components/caixa/composer.tsx:25` | ✅ |
| A conversa volta para a equipe quando a Ana pede transferência, quando o card vai para ganho ou perdido, ou quando o card sai do funil do agente. | `apps/worker/src/agent/apply-lead-event.ts:41-50`, `:229-243`, `:251-256`; `apps/api/src/routes/org/deals.ts:248-254` | ✅ |
| Responder pelo celular não destrava a caixa do CRM. | `docs/decisoes-v1.md` (Integração); `apps/worker/src/messages/outgoing.ts:33-41` | ✅ |
| Botão "Assumir conversa", para a equipe tirar a Ana na hora. Ficou para a v1.1. | `docs/SPEC.md:95` | ❌ |
| Responder pela caixa do CRM renova o silêncio de 48 h da Ana. Hoje não renova; é um limite conhecido. | `docs/SPEC.md:144` | ❌ |
| Evento da Ana mais antigo que o último já aplicado é ignorado, para a ordem não embaralhar. | `apps/worker/src/agent/apply-lead-event.ts:145` | ✅ |
| Evento da Ana com o mesmo horário do anterior não pode ser descartado. Hoje é descartado (`<=` no lugar de `<`), e uma transferência pode se perder. | `apps/worker/src/agent/apply-lead-event.ts:145`; `docs/AUDITORIA.md` (item 8, onda 1) | ❌ |
| Toda mensagem diz quem a mandou: Ana, alguém da equipe pelo CRM ou o celular da clínica. | `apps/worker/src/messages/outgoing.ts:19-41`; `apps/worker/src/evolution/handlers/messages-upsert.ts:23-41` | ✅ |
| Texto de até 4.096 caracteres, legenda de até 1.024 e arquivo de até 16 MB. | `apps/api/src/routes/org/conversations.ts:39`, `:42-48`, `:227` | ✅ |
| Cada pessoa envia no máximo 30 mensagens por minuto. | `apps/api/src/routes/org/conversations.ts:50`; `apps/api/src/plugins/rate-limit.ts:28-41`; `docs/decisoes-v1.md` (Tarefa 16) | ✅ |
| Responsável pela conversa tem de ser membro ativo. | `apps/api/src/routes/org/conversations.ts:116-128` | ✅ |
| Resolver a conversa zera as não lidas; nova mensagem do cliente reabre a conversa. | `apps/api/src/routes/org/conversations.ts:133-135`; `apps/worker/src/messages/ingest.ts:145` | ✅ |
| Atribuir a conversa fica registrado na linha do tempo. | `apps/api/src/routes/org/conversations.ts:141-148` | ✅ |
| "Tentar de novo" só vale para mensagem que falhou, só uma vez, e nunca com a Ana atendendo. | `apps/api/src/routes/org/conversations.ts:255-277` | ✅ |
| A mensagem é gravada antes de ir para o WhatsApp, então nada se perde se o envio cair. | `apps/api/src/inbox/deliver.ts:39-112` | ✅ |
| Envio parado por mais de 2 minutos é marcado como falho. | `apps/worker/src/maintenance/sweep.ts:82-116` | ✅ |
| Se o CRM deu o envio como falho mas o WhatsApp entregou, a mensagem vira "enviada" e o "Tentar de novo" some, para não mandar em dobro (vale por 5 minutos). | `apps/worker/src/messages/outgoing.ts:50-101` | ✅ |
| Envio de documento com tempo de espera de 60 a 120 s. Hoje são 15 s, e PDF grande ainda aparece como falho. | `packages/evolution/src/client.ts:41`; `docs/AUDITORIA.md` (item 5) | ❌ |
| A mesma mensagem do WhatsApp nunca é gravada duas vezes. | `packages/db/src/schema/messages.ts:65`; `apps/worker/src/messages/ingest.ts:188-193` | ✅ |
| O status da mensagem só avança (enviada, entregue, lida), nunca volta. | `apps/worker/src/evolution/handlers/messages-update.ts:36` | ✅ |
| "Aguardando" é cliente sem resposta há mais de 15 minutos; a caixa lista até 200 conversas. | `apps/api/src/inbox/conversations.ts:16-28`, `:38`; `docs/decisoes-v1.md` (Tarefa 30) | ✅ |

## 7. Agenda e Google

| Regra | Onde é garantida | Situação |
|---|---|---|
| Agendamento dura de 5 minutos a 12 horas. | `apps/api/src/routes/org/appointments.ts:22` | ✅ |
| O profissional do agendamento tem de ser membro ativo. | `apps/api/src/routes/org/appointments.ts:80-85` | ✅ |
| Local arquivado ou de outra clínica não é aceito. | `apps/api/src/routes/org/appointments.ts:86-92` | ✅ |
| O card ligado ao agendamento tem de ser do mesmo contato; sem card escolhido, usa o mais recente dele. | `apps/api/src/routes/org/appointments.ts:94-110` | ✅ |
| Agendamento fora do horário de funcionamento do local é recusado. | `apps/api/src/routes/org/appointments.ts:112-128`; `docs/decisoes-v1.md` (Tarefa 27) | ✅ |
| Horário do local: formato HH:MM, fim depois do início, faixas sem sobreposição e no máximo 6 por dia. | `apps/api/src/routes/org/locations.ts:13-29` | ✅ |
| Local nunca é apagado, só arquivado, e não arquiva se tiver agendamento futuro. | `apps/api/src/routes/org/locations.ts:103-121`; `docs/decisoes-v1.md` (Tarefa 27) | ✅ |
| Agendamento não é apagado; muda de status. Tudo fica na linha do tempo. | `apps/api/src/routes/org/appointments.ts:15`, `:161-180` | ✅ |
| A ligação com o Google é por pessoa, em cada clínica. | `packages/db/src/schema/google-calendar-links.ts:30`; `apps/api/src/routes/org/google.ts:52-59`; `docs/decisoes-v1.md` (Tarefa 28) | ✅ |
| A volta do login do Google só vale para quem pediu e expira em 10 minutos. | `apps/api/src/routes/org/google.ts:105-120`; `apps/api/src/google/oauth.ts:4`, `:28-46` | ✅ |
| As chaves de acesso ao Google ficam guardadas cifradas. | `apps/api/src/routes/org/google.ts:126-134` | ✅ |
| Desconectar o Google revoga o acesso e apaga as chaves; os eventos já criados ficam na agenda do Google. | `apps/api/src/routes/org/google.ts:212-237`; `docs/decisoes-v1.md` (Tarefa 29) | ✅ |
| A sincronização é de mão única: o Nexo escreve no Google e só lê de lá para mostrar horários ocupados. | `docs/SPEC.md:160`; `apps/worker/src/google/poll-events.ts` | ✅ |
| Evento pessoal privado aparece como "Ocupado"; evento marcado como livre ou cancelado não aparece. | `apps/worker/src/google/poll-events.ts:106-108`, `:119-121` | ✅ |
| O Nexo lê o Google até 7 dias para trás, a cada 5 minutos. | `apps/worker/src/google/poll-events.ts:17`; `apps/worker/src/index.ts:131-133` | ✅ |
| O evento criado no Google leva nome e telefone do paciente, local e observações. | `apps/worker/src/google/sync-appointment.ts:81-105`; `docs/decisoes-v1.md` (Tarefa 29) | ✅ |
| A integração com o Google é opcional: sem as chaves, fica desligada. | `apps/api/src/config.ts:61-68` | ✅ |
| Enquanto o Google não verificar o app, no máximo 100 pessoas podem conectar a agenda. | `docs/SPEC.md:161` | ⚠️ |
| Membro desativado tem a ligação com o Google cortada. Hoje continua recebendo agendamentos. | `docs/AUDITORIA.md` (outros achados); `apps/worker/src/google/sync-appointment.ts` não confere se o membro está ativo | ❌ |

## 8. IA e API de agentes (chave, limites, prompt injection, o que a IA não pode)

O Nexo **não chama nenhuma IA**: não há biblioteca de IA no código. Quem conversa com o paciente e gasta com IA é a Ana, no n8n. O Nexo só recebe da Ana o que aconteceu (lead, etapa, campos, transferência), pela rota `POST /api/v1/agent/leads`.

| Regra | Onde é garantida | Situação |
|---|---|---|
| A Ana só escreve no CRM (cria e atualiza lead e card); ela não lê nada do CRM, então não consegue tirar dados de lá. | `apps/api/src/routes/v1/agent-leads.ts` (a única rota da Ana); `docs/AUDITORIA.md:52` | ✅ |
| A IA não tem como obter logins, usuários ou dados de outros contatos. | `docs/AUDITORIA.md` (foco 3 e foco 5) | ✅ |
| A chave da API tem formato fixo, é guardada só como "impressão digital" (hash) e aparece uma única vez, na criação. | `apps/api/src/lib/api-keys.ts:6-16`; `apps/api/src/routes/superadmin/agents.ts:177`; `packages/db/src/schema/api-keys.ts:22` | ✅ |
| Chave revogada ou agente inativo é recusado. | `apps/api/src/lib/api-keys.ts:19-34`; `apps/api/src/routes/v1/agent-leads.ts:113`; `apps/api/src/routes/superadmin/agents.ts:180-205` | ✅ |
| Chave errada recebe 401 e fica só no log; o envio não é guardado. | `apps/api/src/routes/v1/agent-leads.ts:64-68`; `docs/decisoes-v1.md` (Final A4) | ✅ |
| Cada agente manda no máximo 120 eventos por minuto; acima disso recebe "espere e tente de novo" (429). | `apps/api/src/routes/v1/agent-leads.ts:22`, `:71-78`; `docs/integracao-n8n.md` | ✅ |
| Cada envio tem no máximo 256 KB; cada campo tem até 2.000 caracteres e só valores simples. | `apps/api/src/routes/v1/agent-leads.ts:63`; `packages/shared/src/agent-api.ts:6`, `:12`, `:60` | ✅ |
| Envio inválido recebe 422, fica registrado como rejeitado e não pode ser reprocessado. | `apps/api/src/routes/v1/agent-leads.ts:81-99`, `:122-128`; `apps/api/src/routes/superadmin/health.ts:126`; `docs/decisoes-v1.md` (Final A4) | ✅ |
| O mesmo evento da Ana aplicado duas vezes não duplica nada. | `apps/worker/src/agent/apply-lead-event.ts:53-69`, `:84` | ✅ |
| O status mandado pela Ana tem de estar no mapa de etapas do agente, e o mapa é conferido contra as etapas do funil. | `apps/worker/src/agent/apply-lead-event.ts:89-90`; `apps/api/src/routes/superadmin/agents.ts:58-77` | ✅ |
| A Ana só mexe em cards do funil dela; se a equipe levou o card para outro funil, ela abre um card novo no funil dela. | `apps/worker/src/agent/apply-lead-event.ts:137-143`; `docs/decisoes-v1.md` (Tarefa 25) | ✅ |
| Os dados mandados pela Ana entram sempre na clínica dona da chave, nunca em outra. | `apps/api/src/routes/v1/agent-leads.ts:130-142` | ✅ |
| Proteção contra prompt injection: o telefone do lead vem sempre do remetente do WhatsApp, nunca de um texto escrito pela IA. | `docs/AUDITORIA.md` (foco 3); vale no fluxo do n8n, e o Nexo não tem como conferir | ⚠️ |
| O nó do n8n que avisa o Nexo nunca derruba a Ana: espera no máximo 5 s, segue mesmo com falha e tenta 3 vezes a cada 5 s. Plano B: desligar o nó. | `docs/integracao-n8n.md`; `docs/SPEC.md:284` | ⚠️ |
| Cota diária de eventos por agente. | `docs/AUDITORIA.md` (item 8) | ❌ |
| Índice no banco para o código do evento, para a conferência de repetidos não ficar lenta com volume. | `docs/AUDITORIA.md` (item 8) | ❌ |

## 9. WhatsApp e Evolution

| Regra | Onde é garantida | Situação |
|---|---|---|
| O aviso da Evolution só é aceito com o segredo certo, conferido antes de ler o conteúdo; segredo errado recebe 404. | `apps/api/src/routes/webhooks/evolution.ts:33-39`; `docs/SPEC.md:282` | ✅ |
| Aviso de instância desconhecida é descartado. | `apps/api/src/routes/webhooks/evolution.ts:59-65` | ✅ |
| A chave da instância (apikey) é conferida quando vem; se vier vazia, o aviso é aceito. | `apps/api/src/routes/webhooks/evolution.ts:66-75`; `docs/decisoes-v1.md` (W12) | ✅ |
| Um segredo por número e apikey obrigatória. Hoje o segredo é um só para todas as clínicas. | `docs/AUDITORIA.md` (item 10) | ❌ |
| Todo aviso é gravado cru antes de ser processado; o processamento roda em fila, com 5 tentativas, e o que travou volta para a fila a cada minuto. | `apps/api/src/routes/webhooks/evolution.ts:77-92`; `apps/api/src/queues.ts:20-22`; `apps/worker/src/maintenance/sweep.ts:24-48`; `docs/SPEC.md:284` | ✅ |
| Aviso da Evolution de até 64 MB (70 MB no proxy); demais chamadas da API até 20 MB. | `apps/api/src/routes/webhooks/evolution.ts:30`; `infra/caddy/Caddyfile:23-24`, `:33` | ✅ |
| O nome da instância é único em toda a plataforma (de 2 a 64 caracteres). | `packages/db/src/schema/whatsapp-connections.ts:21`; `apps/api/src/routes/superadmin/connections.ts:75`; `packages/shared/src/whatsapp.ts:2` | ✅ |
| Ao vincular uma instância que já existe, o Nexo só lê e nunca muda o webhook dela, para não atrapalhar a Ana. | `apps/api/src/routes/superadmin/connections.ts:88-93` | ✅ |
| A apikey da Evolution é guardada cifrada e nunca volta para a tela. | `apps/api/src/routes/superadmin/connections.ts:116`; `apps/api/src/routes/org/connections.ts:11-21` | ✅ |
| O estado do número é conferido a cada 3 minutos; instância sumida conta como desconectada, e a tela mostra "WhatsApp desconectado". | `apps/worker/src/maintenance/connection-state.ts:14`, `:36`; `apps/worker/src/index.ts:202-204`; `apps/web/src/components/app-shell.tsx:118`, `:281` | ✅ |
| Nada muda na Evolution de produção, no fluxo da Ana no n8n nem no banco da Ana sem o OK do Matheus na hora. Teste só na instância `nexo-dev` e só para o número do Matheus. | `CLAUDE.md:50`; `docs/PLANO.md:25` | ⚠️ |

## 10. Segurança da conta (senha, 2FA, sessão, convite)

| Regra | Onde é garantida | Situação |
|---|---|---|
| Só entra quem foi convidado; a única exceção é o primeiro superadmin. | `apps/api/src/auth.ts:73-103`; `docs/decisoes-v1.md` (Tarefa 4) | ✅ |
| O convite vale 7 dias, só para o e-mail convidado, e uma vez só. | `apps/api/src/auth.ts:123`; `apps/api/src/routes/org/members.ts:165`; biblioteca de login (`crud-invites.mjs:272-273`) | ✅ |
| Não se convida quem já é membro nem quem já tem convite pendente. | `apps/api/src/routes/org/members.ts:133-150` | ✅ |
| Ninguém cria clínica por conta própria, e clínica não pode ser apagada. | `apps/api/src/auth.ts:121-122` | ✅ |
| Senha com no mínimo 8 caracteres. | `apps/api/src/auth.ts:45` | ✅ |
| Trocar a senha pelo "esqueci a senha" derruba todas as sessões abertas. | `apps/api/src/auth.ts:47` | ✅ |
| A sessão dura 30 dias e é renovada a cada dia de uso; o cookie é seguro. | `apps/api/src/auth.ts:56-57` | ✅ |
| A sessão do superadmin dura no máximo 24 horas. | `apps/api/src/plugins/auth.ts:51`, `:64-71` | ✅ |
| O superadmin é obrigado a usar 2FA, com 10 códigos reserva; a opção "confiar neste aparelho" está desligada. | `apps/api/src/plugins/auth.ts:116`, `:157-161`; `docs/operacao.md:242` | ✅ |
| Limite de tentativas: login, 3 a cada 10 s; "esqueci a senha", 3 por minuto; código 2FA, 3 a cada 10 s. | padrão da biblioteca de login, guardado na memória do servidor; `docs/SPEC.md:282` | ✅ |
| Só as rotas de login da lista ficam abertas; o resto da biblioteca de login responde 404. | `apps/api/src/plugins/auth.ts:138-151`, `:181-183`; `docs/decisoes-v1.md` (Final A1) | ✅ |
| Em produção, o envio de e-mail (convite e senha) tem de estar configurado, senão o servidor não liga. | `apps/api/src/config.ts:49` | ✅ |
| Desativar um membro derruba as sessões dele naquela clínica. | `apps/api/src/routes/org/members.ts:215-226` | ✅ |
| Desativar um membro fecha também o tempo real dele. Hoje a tela dele continua recebendo atualizações. | `docs/decisoes-v1.md` (M12); `docs/AUDITORIA.md` (outros achados) | ❌ |
| Os registros (logs) escondem senhas, chaves e parâmetros de endereço. | `apps/api/src/logger.ts:4-17` | ✅ |
| O Nexo não pode ser embutido dentro de outro site (proteção contra clique enganoso). | `infra/caddy/Caddyfile:11-13` | ✅ |
| Arquivo enviado é baixado como anexo e isolado, para não rodar código no navegador. | `apps/api/src/routes/media.ts:6`, `:23-31` | ✅ |
| Logo da clínica: até 1 MB e só PNG, JPG, SVG ou WebP, conferido pelo conteúdo do arquivo. | `apps/api/src/routes/org/organization.ts:76-94` | ✅ |
| Chaves de terceiros ficam cifradas e chaves de API só como hash; nenhuma chave secreta vai para o navegador. | `CLAUDE.md:48`; `apps/api/src/config.ts:53`; `docs/SPEC.md:282` | ✅ |
| Proteções extras do navegador: política de conteúdo completa (CSP), conferência de origem nas ações (CSRF) e no tempo real. | `docs/AUDITORIA.md` (outros achados); `apps/api/src/realtime/ws.ts` não confere a origem | ❌ |
| Tempo máximo de inatividade e botão "sair de todos os aparelhos". | `docs/AUDITORIA.md` (outros achados) | ❌ |
| 2FA disponível também para quem não é superadmin. | `docs/AUDITORIA.md` (outros achados) | ❌ |

## 11. Dados pessoais (LGPD) e exclusão

| Regra | Onde é garantida | Situação |
|---|---|---|
| Os dados dos pacientes ficam em servidor sob controle da I.Ara, e a mídia é privada (link que expira em 15 minutos). | `docs/SPEC.md:283`; `packages/storage/src/types.ts:10` | ✅ |
| Consentimento (opt-in) e recusa (opt-out) registrados no contato. O campo existe no banco, mas nada grava nele. | `docs/SPEC.md:283`; `packages/db/src/schema/contacts.ts:18` | ❌ |
| Apagar um contato a pedido dele. Ficou para a v1.1. | `docs/SPEC.md:283` | ❌ |
| Ao apagar um contato, o banco já leva junto conversas, mensagens, cards, linha do tempo e agendamentos. | `packages/db/src/schema` (exclusão em cascata) | ✅ |
| Apagar o contato apaga também a mídia dele. Hoje os arquivos guardados e os avisos crus do webhook ficariam. | `docs/SPEC.md:283` | ❌ |
| Exportar os dados de um contato a pedido dele. | `docs/AUDITORIA.md` (outros achados) | ❌ |
| Os avisos crus do webhook, que guardam mídia e a apikey, têm prazo para serem apagados. Hoje ficam para sempre. | `docs/PLANO.md:434` (v1.1); `docs/operacao.md:149`; `docs/AUDITORIA.md` (outros achados) | ❌ |

## 12. Operação (backup, saúde, migrations só aditivas)

| Regra | Onde é garantida | Situação |
|---|---|---|
| Mudanças no banco (migrations) só acrescentam: nunca apagam tabela, coluna ou dado sem o Matheus pedir. Até hoje foi seguido, mas nenhuma verificação automática barra. | `CLAUDE.md:46`; `docs/PLANO.md:17`; `docs/SPEC.md:286` | ⚠️ |
| No deploy, as mudanças do banco rodam antes de os serviços ligarem. | `.github/workflows/deploy.yml:83`; `docs/operacao.md` | ✅ |
| Deploy só manual (botão ou etiqueta `prod-*`) e sempre com a versão informada. | `.github/workflows/deploy.yml:5-8`; `docker-compose.prod.yml:50` | ✅ |
| Voltar para a versão anterior funciona porque o banco só recebe acréscimos. | `docs/operacao.md` | ⚠️ |
| Cada serviço recebe só as próprias variáveis secretas. | `docker-compose.prod.yml:3`; `docs/operacao.md` | ✅ |
| Backup diário às 3 h para o R2, cifrado, guardado por 30 dias e feito por um usuário do banco que só lê. | `infra/backup/backup.sh:2`, `:44`, `:62`; `infra/postgres-prod/02-backup-role.sh:10`; `docs/operacao.md:29`, `:161`; `docs/SPEC.md:284` | ✅ |
| Restaurar sempre num banco novo, e testar a restauração antes do go-live. | `docs/operacao.md:209-227`, `:261` | ⚠️ |
| Antes de pôr clientes no ar: armazenamento de arquivos (R2) ligado, 2FA do superadmin ativo e restauração testada. | `docs/operacao.md:261-267` | ⚠️ |
| Nunca trocar a chave de cifragem (`APP_ENCRYPTION_KEY`), senão as chaves do WhatsApp e do Google ficam ilegíveis. | `docs/operacao.md:277`; `apps/api/src/config.ts:53` | ⚠️ |
| Nunca ler nem editar o arquivo de segredos (`.env`); variável nova entra no `.env.example`. | `CLAUDE.md:47` | ⚠️ |
| O painel de saúde do superadmin lista os eventos com erro e permite reprocessar. | `apps/api/src/routes/superadmin/health.ts:18-148`; `docs/SPEC.md:284-285` | ✅ |
| A verificação de saúde (`/api/health`) confere também o banco. Hoje responde "ok" sem olhar o banco. | `apps/api/src/routes/health.ts:5`; `docs/decisoes-v1.md` (itens adiados) | ❌ |
| Redis (a fila) protegido por senha. | `docs/AUDITORIA.md` (outros achados) | ❌ |
| Deploy só a partir da branch principal. Hoje aceita qualquer branch. | `docs/AUDITORIA.md` (outros achados); `.github/workflows/deploy.yml:5-8` | ❌ |

---

## Faltando ou precisa de decisão do Matheus

Do mais grave ao menos grave. "Decisão" marca o que depende de escolha de negócio, não só de código.

| # | O que falta | Risco | Recomendação |
|---|---|---|---|
| 1 | Evento da Ana com o mesmo horário do anterior é descartado (`<=` em `apply-lead-event.ts:145`). | Uma transferência da Ana pode se perder: a conversa fica presa em "Ana está atendendo" e a equipe não consegue responder pelo CRM. | Trocar `<=` por `<`. É uma mudança de um caractere, prevista na onda 1 da auditoria; fazer já. |
| 2 | Dois cards automáticos podem nascer juntos (corrida em `packages/db/src/pipelines.ts:130-188`). | A Ana passa a mover só o card mais novo, e o outro fica parado no funil, com número errado no painel. | Trava no banco (índice único parcial ou trava por contato), como pede o item 3 da auditoria, e limpeza dos já duplicados com o seu OK. |
| 3 | Quem chega primeiro só com @lid e depois com número vira dois contatos. | Duas conversas e dois cards da mesma pessoa; a conversa antiga fica para sempre em "Aguardando". | Gravar o número no contato @lid, fazer a Ana procurar também pelo @lid e criar a juntada de contatos (item 4 da auditoria). |
| 4 | Segredo do webhook único para todas as clínicas, e apikey opcional. | Se esse segredo vazar, alguém consegue injetar mensagens falsas em qualquer clínica. | Segredo por número e apikey obrigatória (item 10 da auditoria). |
| 5 | LGPD: não há como apagar nem exportar um contato, opt-in/opt-out não é gravado, e os avisos crus (com mídia e apikey) ficam para sempre. | Um pedido de exclusão de paciente não pode ser atendido, e o volume de dado sensível guardado só cresce. | Decisão: prazo de retenção dos avisos crus (ex.: 30 dias). Depois, rota de exclusão que leve mídia e avisos crus junto, exportação e gravação do consentimento. |
| 6 | Membro desativado continua recebendo agendamentos no Google, a ligação com o Google não é cortada e o tempo real dele segue aberto. | Ex-funcionário continua vendo nomes, telefones e horários de pacientes. | Ao desativar: revogar o Google, parar a sincronização e fechar o tempo real. |
| 7 | Prompt injection e gasto com IA ficam fora do Nexo: o telefone vir do remetente só existe no combinado do n8n, um paciente pode induzir a Ana a mover o próprio card (até ganho ou perdido), e o Nexo não tem limite de gasto com IA porque o gasto acontece no n8n. | Um paciente mal-intencionado pode bagunçar o funil, e uma conversa em laço pode gerar gasto alto de IA sem ninguém ver. | Decisão: a Ana pode marcar ganho ou perdido? Se não, tirar essas etapas do mapa dela. Conferir no n8n que o telefone vem do remetente e pôr limite de gasto mensal no provedor de IA. |
| 8 | O Google recebe nome, telefone e observações do paciente, e títulos de eventos pessoais não privados aparecem para a clínica. | Dado de saúde sai para a conta Google de cada profissional, e a agenda pessoal fica exposta para a equipe. | Decisão: mandar ao Google só "Atendimento + horário" e mostrar todo evento pessoal como "Ocupado". |
| 9 | Tempo real sem controle de vazão (item 6 da auditoria). | Uma rajada de eventos pode travar a API para todas as clínicas. | Agrupar as atualizações na tela e limitar a vazão, como sugere a auditoria. |
| 10 | API de agentes sem cota diária e sem índice no código do evento. | Um laço no n8n pode encher o banco, e a conferência de repetidos fica lenta com o volume. | Cota diária por agente e índice no código do evento (item 8 da auditoria). |
| 11 | Proteções extras do navegador ausentes: CSP completa, conferência de origem (CSRF) e origem do tempo real. | Hoje a defesa depende só do cookie; um site malicioso aberto ao mesmo tempo tem mais espaço para agir. | Implementar as três, como listado na auditoria. |
| 12 | Sessão de 30 dias, sem tempo de inatividade, sem "sair de todos os aparelhos", e 2FA só para o superadmin. | Celular perdido ou computador compartilhado na recepção fica logado por um mês. | Decisão: tempo de inatividade (ex.: 12 h), botão "sair de todos" e 2FA opcional para o admin. |
| 13 | Os papéis "gestor" e "vendedor" não existem: o usuário comum vê tudo, inclusive o painel de números e as conversas de todos. | Vendedor vê o faturamento e a carteira dos colegas; isso pode não ser o que a clínica espera. | Decisão: quais papéis existem e o que cada um vê. Hoje é "todos veem tudo" (`docs/SPEC.md:309`), e "só minhas conversas" está como "Depois" (`docs/SPEC.md:202`). |
| 14 | Rebaixar o plano não trata usuários acima do novo limite (a SPEC só fala de funis e números). | A clínica rebaixa e continua com mais usuários ativos do que o plano permite. | Decisão: bloquear o rebaixamento até caber, ou deixar os excedentes só leitura. |
| 15 | Envio de documento com 15 s de espera (o pedido era 60 a 120 s). | PDF grande aparece como falho; a proteção dos 5 minutos evita o envio em dobro, mas a tela confunde a equipe. | Aumentar o tempo de espera do envio de mídia (item 5 da auditoria). |
| 16 | Sem botão "Assumir conversa", e responder pelo CRM não renova o silêncio de 48 h da Ana. | Para tirar a Ana, a equipe precisa mover o card; e a Ana pode voltar a falar com quem a equipe já está atendendo. | Fazer na v1.1, como previsto na SPEC. |
| 17 | Card manual repetido não mostra aviso (sua decisão foi "permitido, com aviso"). | A equipe cria cards em dobro sem perceber, e o painel conta errado. | Mostrar o aviso "este contato já tem card neste funil" antes de criar. |
| 18 | O funil para de mostrar cards depois de 2.000, sem aviso. | Em clínica com muito volume, cards somem da tela sem ninguém saber por quê. | Avisar quando o limite for atingido e paginar o funil. |
| 19 | "Etapa inicial tem de ser aberta" só é conferida na tela. | Quem chamar a API direto pode pôr "ganho" como etapa inicial, e cards nasceriam fechados. | Repetir a conferência no servidor. |
| 20 | Módulo IA da I.Ara: a marca existe no plano Premium, mas o módulo não existe e nada confere. | Baixo hoje; vira risco no dia em que o módulo for criado e alguém esquecer a trava. | Decisão: manter a marca só como vitrine ou tirá-la até o módulo existir; quando for criado, conferir no servidor. |
| 21 | "Migrations só aditivas" é só combinado; nenhuma verificação automática barra. | Uma mudança que apague coluna passaria e quebraria a volta de versão. | Verificação no CI que recusa DROP, TRUNCATE, DELETE e UPDATE nas migrations. |
| 22 | Saúde não confere o banco, Redis sem senha e deploy aceita qualquer branch. | Falhas silenciosas: o monitor diz "ok" com o banco fora, e uma branch de teste pode ir para produção. | Saúde checando banco e Redis, senha no Redis e deploy só da branch principal. |
| 23 | Agendamentos sobrepostos para o mesmo profissional não geram aviso. | Baixo: dois pacientes marcados no mesmo horário. | Decisão: avisar (sem bloquear) quando o profissional já tiver horário ocupado. |
