# WhatsApp pela Z-API no Nexo — desenho

**Data:** 15/12/2026
**Status:** decisões tomadas pelo Matheus no questionário de 15/12/2026. Os pontos marcados como "decisão técnica" são escolhas minhas: ele pode revisar.
**Validação:** sexta-feira, 18/12/2026, com o número pessoal do Matheus.

## Por que

O Nexo é o CRM. Ele não é uma IA de atendimento. A empresa cliente conecta o próprio WhatsApp e conversa com os clientes dela dentro do Nexo. Isso vale para conversas individuais, grupos, comunidades e canais, tudo pela tela Conversas.

Hoje a conexão é feita pela Evolution API, que roda num servidor nosso com Baileys. Com ela, a I.Ara cuida de servidor, atualização e falhas do Baileys para cada cliente.

A Z-API entrega o mesmo WhatsApp não oficial como serviço pago por número e tira essa manutenção da I.Ara. O risco de banimento é o mesmo nas duas.

A API oficial da Meta é o caminho para quem não pode perder o número. Ela fica preparada no código, mas não é construída agora.

## Decisões do Matheus

| Tema | Decisão |
|---|---|
| Conta Z-API | A Nexo contrata. A I.Ara vira parceira da Z-API, cria as instâncias, e o custo entra no plano do cliente. Nenhum preço aparece no produto. |
| Evolution | Continua como opção. A Z-API vira o padrão para clientes novos. Be essence e Ana continuam na Evolution até uma migração combinada com o Matheus. |
| API oficial da Meta | Só a base pronta agora: o provedor fica abstrato no código e a tela mostra "API oficial: em breve". A integração completa vira um plano próprio. |
| Quem conecta | Só a I.Ara (superadmin) cria a conexão e vincula o número. |
| Reconexão | Quando o número cai, o admin do cliente lê o QR de novo em Configurações › WhatsApp. A I.Ara é avisada pela tela Saúde do superadmin, que já lista as conexões desconectadas primeiro. Aviso por e-mail ou WhatsApp fica fora da fase 1. |
| Números por empresa | Pelo plano: Essencial 1, Profissional 3, Premium 5. É o limite `whatsappConnections` que já existe. |
| Tipos de mensagem | Os mesmos da Evolution hoje: texto, foto, áudio, documento e vídeo, nos dois sentidos, com entregue e lida. |
| Grupos e comunidades | O usuário lê e responde pelo Nexo. Eles aparecem só em Conversas, com filtro "Grupos" e contador próprios, e nunca viram card no Funil. Ficam fora do Painel, dos relatórios, do Funil, de Contatos e dos contadores atuais da Caixa ("Todas", "Aguardando", "Não lidas"). A equipe responde no grupo, mas grupo não tem responsável. (Decisões de 15/12/2026.) |
| Outros recursos | Canais do WhatsApp (publicar e ver reações) e listas de transmissão. |
| Listas de transmissão | Envio um a um: a mesma mensagem vai para cada contato separado, com intervalo entre os envios para reduzir o risco de banimento. As respostas caem na conversa individual de cada um. |
| Ana | Só quem contratar as soluções de IA da Nexo recebe a Ana como atendente. O liga e desliga é por empresa (módulo de IA). |
| Prazo | Começa já, em paralelo. Garantido para sexta, 18/12: conversas individuais pela Z-API (conectar, receber, responder, mídia e status). Meta de sexta: grupos e comunidades em Conversas, só se as individuais estiverem verdes na quinta, 17/12. Canais, listas e Meta ficam para depois. |
| Número de teste | O número pessoal do Matheus fica conectado ao Nexo. O segundo chip dele faz o papel do cliente e é o único número em `WHATSAPP_TEST_ALLOWLIST`. O grupo de teste tem só esses dois números. |
| Conta Z-API hoje | O Matheus ainda vai criar. Ele recebe um passo a passo clicável (`docs/guia-zapi.md`). |

## Fases

Cada fase vira um plano próprio, que entrega software que funciona sozinho.

1. **Fase 1 (sexta, 18/12): conversas individuais pela Z-API.** O superadmin vincula uma instância e o admin reconecta pelo QR. Recebe e envia texto e as quatro mídias, com status e eco do que foi enviado pelo celular. Os eventos de grupo, comunidade, canal e status do WhatsApp são descartados nesta fase. A Evolution continua funcionando igual.
2. **Parte B da fase 1 (meta de sexta): grupos e comunidades em Conversas.** Só começa se as individuais estiverem verdes na quinta, 17/12, e roda num ramo próprio. Se não estiver pronta na sexta de manhã, fica fora da validação e segue na semana seguinte. A conversa ganha um tipo (individual ou grupo), cada mensagem guarda quem escreveu e a Caixa ganha o filtro "Grupos". Comunidades: as mensagens que chegam marcadas como grupo (`isGroup`) são tratadas como grupo; o resto do formato de comunidade não foi verificado e é conferido no teste real. O desenho está em "Desenho dos grupos (Parte B)".
3. **Fase 3: canais e listas de transmissão.** Canais: publicar e ver reações. Listas: envio um a um com intervalo, com as respostas nas conversas individuais.
4. **Fase 4: API oficial da Meta.** Antes de construir, decidir entre a I.Ara virar Tech Provider da Meta ou usar um BSP. Inclui janela de 24 h, modelos de mensagem e assinatura `X-Hub-Signature-256`.
5. **Ana na Z-API.** Depende de liberar o módulo de IA por empresa, o que o código ainda não faz, e de mudar o fluxo n8n da Ana. As duas mudanças precisam de ok do Matheus. Não entra na fase 1.

## Metas da fase 1

- Uma empresa com conexão Z-API conversa com contatos individuais no Nexo igual a uma empresa na Evolution. Recebe, responde, manda e recebe as quatro mídias e vê enviada, entregue e lida.
- Mensagens mandadas pelo celular do cliente aparecem no Nexo, sem duplicar a que o próprio Nexo enviou.
- Contato novo que chega pela Z-API cria contato, conversa e card automático no Funil, pela mesma regra da Evolution (`ensureAutoDeal`).
- O superadmin vincula uma instância Z-API pela tela Superadmin. O admin do cliente reconecta pelo QR em Configurações › WhatsApp.
- O aviso "WhatsApp desconectado" funciona para a Z-API.

## O que fica fora da fase 1

- Canais, listas de transmissão e status do WhatsApp (fase 3). Grupos e comunidades são a Parte B, meta de sexta.
- Criar instância pela API de parceiro da Z-API. Isso só vale a partir de 10 instâncias. Até lá, o Matheus cria no painel e o superadmin cola o id e o token.
- A Meta (fase 4) e a Ana na Z-API.
- Migrar Be essence ou a Ana para a Z-API.
- Importar histórico. A Z-API não entrega histórico de mensagens.

## O que não pode acontecer

- Nenhuma mensagem de teste sai para número que não seja o do Matheus.
- Nada muda na Evolution de produção, no fluxo da Ana (n8n) nem no Postgres da Ana.
- O token da Z-API não vai para o navegador, para log nem para o repositório.
- Uma empresa não pode ver nem receber evento de conexão de outra.
- A mesma mensagem não aparece duas vezes na conversa: uma do envio do Nexo e outra do eco.

## Restrições

- Migrations só aditivas.
- Variável nova vai para o `.env.example`. O `.env` não é lido nem editado.
- Textos em pt-BR com acento. Nenhum preço aparece no produto.
- Nenhuma dependência nova: o cliente da Z-API usa `fetch`, como o da Evolution.
- O webhook da Z-API só aceita HTTPS. O teste real precisa do servidor novo da Hetzner ou de um túnel, e um túnel exige instalar uma ferramenta (por exemplo `cloudflared`). Isso será pedido ao Matheus na hora, com o motivo.
- Push, PR e merge só quando o Matheus pedir.

## Abordagens consideradas

1. **Provedor por conexão, Z-API padrão e Evolution mantida (escolhida).** Cada conexão do WhatsApp diz qual provedor usa. A entrada (webhook) e a saída (envio) passam por um adaptador por provedor, e todo o resto é igual: contato, conversa, card, mídia no R2, status e tempo real. O custo é refatorar a parte de envio e de mídia, que hoje chama a Evolution direto. Em troca, a Meta (fase 4) entra como um terceiro adaptador sem mexer no resto.
2. **Trocar a Evolution pela Z-API de vez.** É mais simples no código, mas obriga a migrar Be essence e a Ana antes de sexta, contrariando a decisão do Matheus, e tira o plano B.
3. **Serviço separado de "canal" com fila própria e formato único de mensagem.** É a arquitetura mais limpa para muitos provedores, mas não cabe até sexta e repete o que o worker já faz.

## Desenho da fase 1

### Dados (migration 0019, aditiva)

A tabela `whatsapp_connections` ganha quatro colunas:

- `provider`: `text not null default 'evolution'`, com os valores `'evolution' | 'zapi' | 'meta'`. As conexões de hoje ficam `evolution` sem mudar nada.
- `external_id`: id da instância na Z-API, único por provedor (`unique (provider, external_id)`).
- `credentials_encrypted`: token da instância Z-API cifrado com a mesma cifra AES-256-GCM da apikey da Evolution (`app.cipher`).
- `webhook_secret_hash`: SHA-256 do segredo que vai na URL do webhook dessa conexão.

`instance_name` continua obrigatório e único. Para a Z-API ele é o apelido interno digitado pelo superadmin, com a mesma regra de hoje (`INSTANCE_NAME_PATTERN`).

`webhook_events.source` aceita `'zapi'`. Nasce a fila `zapi-events`.

### Entrada: webhook

- Rota `POST /webhooks/zapi/:connectionId/:secret`. **Decisão técnica:** a Z-API não assina o webhook, então cada conexão tem o próprio segredo na URL. Um segredo vazado afeta só uma conexão, e não todas como no segredo único da Evolution, que já é um risco listado em REGRAS-E-TRAVAS.
- O segredo é conferido antes de ler o corpo: busca a conexão e compara o hash com `timingSafeEqual`. Conexão inexistente, que não é Z-API ou com segredo errado responde 404.
- O `instanceId` do corpo precisa ser igual ao `external_id` da conexão. Se não for, responde 200 e descarta, para a Z-API não ficar reenviando.
- O evento é gravado bruto em `webhook_events` (source `zapi`, `event` = campo `type` do corpo) e um job entra na fila `zapi-events`. É o mesmo padrão da Evolution, com reprocessamento pela tela Saúde.
- O segredo da URL não vai para o log (`redactUrl`).

### Processamento no worker

- O formato interno da mensagem (`NormalizedMessage`) sai da pasta da Evolution e vira genérico (`apps/worker/src/messages/normalized.ts`), com `media.url` opcional.
- O normalizador da Z-API converte o `ReceivedCallback`:
  - O telefone vira o JID `<dígitos>@s.whatsapp.net`. É o mesmo formato da Evolution, para o contato ser o mesmo se a empresa trocar de provedor.
  - Um `@lid` fica como JID, sem telefone.
  - Mensagens com `isGroup`, `isNewsletter`, `broadcast` ou `isStatusReply` são descartadas na fase 1.
  - `fromMe` com `fromApi` vira `source: "api"`, `fromMe` sem `fromApi` vira `"phone"`, e o resto vira `"unknown"`, como na Evolution.
- O handler de mensagem recebida é o mesmo da Evolution (`messages-upsert`), separado num `handleIncomingMessage(ctx, msg)` que os dois provedores chamam. Ele cobre dedupe por `waMessageId`, anexar o eco ao envio pendente do CRM, `ingestMessage`, tempo real, mídia e `ensureAutoDeal`.
- O status do `MessageStatusCallback` segue esta tabela, e só avança (`shouldApply`):

  | Z-API | Nexo |
  |---|---|
  | `SENT` | enviada |
  | `RECEIVED` | entregue |
  | `READ` | lida |
  | `PLAYED` | lida |
  | `READ_BY_ME` | ignorado |

- `DeliveryCallback` com `error` marca a mensagem como falhou.
- `ConnectedCallback` e `DisconnectedCallback` mudam o status da conexão e publicam o aviso.

### Saída: envio

- O envio escolhe o adaptador pelo `provider` da conversa. A Z-API usa `/send-text` e as rotas de mídia (`/send-image`, `/send-audio`, `/send-video`, `/send-document/{ext}`), com o arquivo em base64 com prefixo `data:`.
- O `waMessageId` gravado é o `messageId` da resposta. É ele que volta no eco e no status.
- O destino é o número em dígitos. Se o contato só tem `@lid`, o envio vai para o `@lid`.
- **Trava de teste (decisão técnica):** a variável `WHATSAPP_TEST_ALLOWLIST` recebe números separados por vírgula. Quando está preenchida, qualquer envio para fora da lista falha com "Envio bloqueado: número fora da lista de teste". Vazia, não restringe nada (produção). Vale para os dois provedores e garante em código a regra "só o número do Matheus em testes".

### Mídia recebida

A Z-API manda um link de cada mídia, válido por 30 dias. O worker baixa o arquivo desse link e grava no R2, como já faz com a Evolution.

O link é lido do `raw` da mensagem. O download só aceita `https`, tem limite de 100 MB e para depois de 60 s.

### Conexão

- **Superadmin, vincular:** escolhe o provedor. Z-API vem marcada, Evolution fica como alternativa e "API oficial da Meta" aparece desabilitada com "em breve".
  - Para a Z-API, o superadmin informa apelido, id da instância e token.
  - O servidor confere a instância em `/status`, grava o token cifrado, gera o segredo e configura todos os webhooks com `update-every-webhooks`, com `notifySentByMe: true`.
  - Respeita o limite do plano.
- **Admin do cliente, reconectar:** usa as mesmas rotas de hoje (`connect` e `qr`). Para a Z-API, o servidor pede `/qr-code/image`.
  - **Decisão técnica:** a tela atualiza o QR a cada 15 s na Z-API (a Z-API pede entre 10 e 20 s). Na Evolution continua a cada 5 s.
  - Quando `/status` responde conectado, o QR fecha.
- **Conferência periódica:** a varredura de 3 min passa a valer por provedor. Na Z-API ela usa `/status`.

### Quem configura o quê

| Variável | Uso |
|---|---|
| `ZAPI_CLIENT_TOKEN` | Token de segurança da conta, enviado no cabeçalho `Client-Token`. |
| `ZAPI_BASE_URL` | Endereço da API. O padrão é `https://api.z-api.io`. |
| `PUBLIC_WEBHOOK_BASE_URL` | Endereço HTTPS público que recebe os webhooks, para todos os provedores. Na Evolution, `EVOLUTION_PUBLIC_WEBHOOK_URL` continua valendo e tem prioridade. |
| `WHATSAPP_TEST_ALLOWLIST` | Trava de teste, descrita acima. |

## Desenho dos grupos (Parte B)

**O grupo é um contato do tipo "grupo".** **Decisão técnica:** o grupo vira um contato com `kind = 'grupo'`, sem telefone. O `waJid` é o id do grupo e o nome é o `chatName`. Assim, o que já existe funciona sem mudança:

- toda conversa continua tendo um contato (`contactId` é obrigatório);
- o cabeçalho da conversa mostra o nome do grupo;
- o envio usa `phone ?? waJid`, e a Z-API aceita o id do grupo no campo `phone`.

**Dados (migration 0020, aditiva):**

- `contacts.kind`: `'pessoa' | 'grupo'`, padrão `'pessoa'`.
- `conversations.kind`: `'individual' | 'grupo'`, padrão `'individual'`. A Caixa e o Painel filtram por ele sem precisar juntar tabelas.
- `messages.sender_name` e `messages.sender_jid`: quem escreveu cada mensagem do grupo.

**Regras:**

- Grupo nunca cria card (`ensureAutoDeal` não roda).
- Grupo não aparece em Contatos nem no seletor de contato do Funil.
- Os filtros e contadores atuais da Caixa e todas as métricas do Painel e dos relatórios contam só `kind = 'individual'`.
- O filtro novo "Grupos" mostra os grupos abertos, e o contador "grupos" conta os que têm mensagens não lidas.
- Atribuir responsável a um grupo é recusado (422 `group_not_assignable`), e a tela esconde "Atribuir".
- O balão de mensagem recebida em grupo mostra o nome de quem escreveu.
- A ficha do grupo mostra o nome e "Grupo do WhatsApp. Não entra no Funil nem no Painel."
- Mensagens de pessoas dentro do grupo não criam nem alteram contatos individuais.
- Os grupos que chegam pela Evolution continuam ignorados, como hoje.

## O que fica para quem constrói

- Nomes internos de funções e arquivos novos, seguindo o padrão do pacote `@nexo/evolution`.
- Como reaproveitar os testes da Evolution como modelo para os da Z-API.
- O texto exato das mensagens de erro novas, em pt-BR, seguindo `CODE_MESSAGES`.

## Riscos

- **O formato real do webhook pode diferir da documentação.** As fixtures da fase 1 saem da documentação. O teste real de sexta grava os payloads de verdade como fixtures novas, e o normalizador é ajustado se precisar.
- **Banimento do número do Matheus.** O teste usa poucas mensagens, só entre os dois números dele, e a trava de teste impede envio para fora.
- **Webhook público:** sem o servidor novo ou um túnel até quinta, o teste de sexta não recebe mensagens. Esse é o ponto que mais pode atrasar.
