# WhatsApp pela Uazapi no Nexo — desenho

**Data:** 15/12/2026
**Status:** decisões do Matheus no questionário de 15/12/2026 e na troca da Z-API pela Uazapi, no mesmo dia. Os pontos marcados como "decisão técnica" são escolhas minhas: ele pode revisar.
**Substitui:** o desenho da Z-API do mesmo dia (commits `570d592` e `1e435ca`).
**Validação:** sexta-feira, 18/12/2026, com dois números do Matheus.

## Por que

O Nexo é o CRM. Ele não é uma IA de atendimento. A empresa cliente conecta o próprio WhatsApp e conversa com os clientes dela dentro do Nexo. Isso vale para conversas individuais, grupos, comunidades e canais, tudo pela tela Conversas.

Hoje a conexão é feita pela Evolution API, que roda num servidor nosso com Baileys. Com ela, a I.Ara cuida de servidor, atualização e falhas para cada cliente.

A Uazapi entrega o mesmo WhatsApp não oficial como serviço. Ela tira essa manutenção da I.Ara, e o preço é por servidor, não por número. O risco de banimento é o mesmo da Evolution e da Z-API.

A Z-API foi descartada pelo Matheus em 15/12. Ela cobra cerca de R$ 100 por número por mês e não reduz os riscos de uma API não oficial.

A API oficial da Meta é o caminho para quem não pode perder o número. Ela fica preparada no código, mas não é construída agora.

## Preço da Uazapi

Os valores abaixo vieram da página oficial (`uazapi.dev`), lida pelo resultado de busca. A página monta o conteúdo com JavaScript e não pôde ser lida direto. Confira na hora de contratar.

| Plano | Preço por mês | Números |
|---|---|---|
| Entrada | R$ 38 | 2 |
| LITE (servidor) | R$ 138 | até 100 |
| PRO (servidor) | R$ 195 | até 300 |

A comparação com a Z-API, para 100 números: cerca de R$ 7.500 por mês na Z-API contra R$ 138 no LITE.

## Decisões do Matheus

| Tema | Decisão |
|---|---|
| Provedor | A Uazapi é o WhatsApp padrão dos clientes novos (15/12/2026). |
| Conta | A Nexo contrata um servidor Uazapi, e o custo entra no plano do cliente. Nenhum preço aparece no produto. |
| Evolution | Continua como opção. Be essence e Ana continuam na Evolution até uma migração combinada com o Matheus. |
| API oficial da Meta | Só a base pronta agora: o provedor fica abstrato no código e a tela mostra "API oficial: em breve". A integração completa vira um plano próprio. |
| Quem conecta | Só a I.Ara (superadmin). Com o token de administrador do servidor, o Nexo cria a instância sozinho. |
| Reconexão | Quando o número cai, o admin do cliente lê o QR de novo em Configurações › WhatsApp. A I.Ara vê as conexões desconectadas primeiro na tela Saúde. Aviso por e-mail ou WhatsApp fica fora da fase 1. |
| Números por empresa | Pelo plano: Essencial 1, Profissional 3, Premium 5. É o limite `whatsappConnections` que já existe. |
| Tipos de mensagem | Os mesmos da Evolution hoje: texto, foto, áudio, documento e vídeo, nos dois sentidos, com entregue e lida. |
| Grupos e comunidades | O usuário lê e responde pelo Nexo, só em Conversas, com filtro "Grupos" e contador próprios. Nunca viram card. Ficam fora do Painel, dos relatórios, do Funil, de Contatos e dos contadores atuais da Caixa ("Todas", "Aguardando", "Não lidas"). A equipe responde no grupo, mas grupo não tem responsável. |
| Outros recursos | Canais do WhatsApp (publicar e ver reações) e listas de transmissão. |
| Listas de transmissão | Envio um a um, com intervalo entre os envios. As respostas caem na conversa individual de cada contato. |
| Ana | Só quem contratar as soluções de IA da Nexo recebe a Ana. O liga e desliga é por empresa (módulo de IA). |
| Prazo | Garantido para sexta, 18/12: conversas individuais pela Uazapi. Meta de sexta: grupos e comunidades, só se as individuais estiverem verdes na quinta, 17/12. Canais, listas e Meta ficam para depois. |
| Números de teste | O número pessoal do Matheus fica conectado ao Nexo. O segundo chip dele faz o papel do cliente e é o único número em `WHATSAPP_TEST_ALLOWLIST`. O grupo de teste tem só esses dois números. |

## Fases

1. **Parte A da fase 1 (sexta): conversas individuais pela Uazapi.**
   - O superadmin cria a conexão e o admin conecta pelo QR.
   - Recebe e envia texto e as quatro mídias, com status e eco do que foi enviado pelo celular.
   - Os eventos de grupo, canal e status do WhatsApp são descartados.
   - A Evolution continua igual.
2. **Parte B da fase 1 (meta de sexta): grupos e comunidades em Conversas.**
   - Só começa se a Parte A estiver verde na quinta e roda num ramo próprio. Se não estiver pronta na sexta de manhã, fica fora da validação.
   - As mensagens de comunidade que chegam como grupo (`isGroup`) são tratadas como grupo. O resto é conferido no teste real.
3. **Fase 3: canais e listas de transmissão.** A Uazapi já tem rotas para isso: canal (`@newsletter`, com publicar e reagir) e campanhas com intervalo, pausa e retomada (`sender/simple`).
4. **Fase 4: API oficial da Meta.** Decidir entre a I.Ara virar Tech Provider ou usar um BSP.
5. **Recuperar mensagens perdidas.** Ler `GET /webhook/errors` e `POST /message/find` para buscar o que não chegou enquanto o webhook estava fora (veja Riscos).
6. **Ana na Uazapi.** Depende de liberar o módulo de IA por empresa e de mudar o n8n, com ok do Matheus.

## O que não pode acontecer

- Nenhuma mensagem de teste sai para número que não seja o segundo chip do Matheus.
- Nada muda na Evolution de produção, no fluxo da Ana (n8n) nem no Postgres da Ana.
- O token da instância e o token de administrador não vão para o navegador, para log, para o banco em texto puro nem para o repositório. Isso inclui o token que a Uazapi manda dentro de cada aviso.
- Uma empresa não pode ver nem receber evento de conexão de outra.
- A mesma mensagem não aparece duas vezes na conversa.
- Um grupo não muda nenhum número do Painel nem os contadores de atendimento.

## Restrições

- Migrations só aditivas.
- Variável nova vai para o `.env.example`. O `.env` não é lido nem editado.
- Textos em pt-BR com acento. Nenhum preço aparece no produto.
- Nenhuma dependência nova: o cliente da Uazapi usa `fetch`, como o da Evolution.
- O webhook precisa de um endereço HTTPS público: o servidor novo da Hetzner ou um túnel. O túnel exige instalar uma ferramenta, e isso será pedido ao Matheus na hora.
- Push, PR e merge só quando o Matheus pedir.

## Abordagem

Cada conexão do WhatsApp diz qual provedor usa: `evolution`, `uazapi` ou `meta`.

- **A entrada** (webhook) e **a saída** (envio e download de mídia) passam por um adaptador por provedor.
- **Todo o resto é igual:** contato, conversa, card, mídia no R2, status, tempo real e varreduras.

A Meta entra depois como mais um adaptador.

## Desenho da Parte A

### Dados (migration 0019, aditiva)

A tabela `whatsapp_connections` ganha:

- `provider`: `text not null default 'evolution'`, com `'evolution' | 'uazapi' | 'meta'`.
- `credentials_encrypted`: token da instância Uazapi, cifrado com AES-256-GCM (`app.cipher`), como a apikey da Evolution.
- `webhook_secret_encrypted`: segredo da URL do webhook, cifrado. **Decisão técnica:** cifrado e não com hash, porque a varredura precisa religar o webhook com a mesma URL quando a Uazapi o desliga.

`instance_name` continua obrigatório e único: na Uazapi é o nome da instância no servidor.

`webhook_events.source` aceita `'uazapi'`. Nasce a fila `uazapi-events`.

### Variáveis

| Variável | Uso |
|---|---|
| `UAZAPI_BASE_URL` | Endereço do servidor Uazapi contratado. |
| `UAZAPI_ADMIN_TOKEN` | Token de administrador do servidor (cabeçalho `admintoken`). Só a API usa. |
| `PUBLIC_WEBHOOK_BASE_URL` | Endereço HTTPS público que recebe os webhooks. |
| `WHATSAPP_TEST_ALLOWLIST` | Números permitidos em teste. Vazia em produção. |

### Entrada: webhook

- Rota `POST /webhooks/uazapi/:connectionId/:secret`. A Uazapi não assina o webhook, então há duas travas:
  - **o segredo da URL, próprio de cada conexão.** Ele é conferido antes de ler o corpo e, se não bater, responde 404;
  - **o `token` que vem no corpo,** que precisa ser igual ao token da instância. Se não for, responde 200 e descarta.
- O `token` é **apagado do corpo antes de gravar** em `webhook_events`.
- O evento é gravado bruto (`event` = `EventType`) e enfileirado em `uazapi-events`. A resposta é imediata, como a Uazapi pede.
- O segredo não vai para o log.

### Processamento no worker

- O formato interno da mensagem (`NormalizedMessage`) vira genérico e fica em `apps/worker/src/messages/normalized.ts`.
- O normalizador da Uazapi lê `message`. Os campos vêm de https://docs.uazapi.com/reference/webhooks/messages.md:
  - `messageid` vira o id da mensagem, e `messageTimestamp` (em milissegundos) vira a hora de envio.
  - `chatid` em `@s.whatsapp.net` vira o JID do contato e o telefone em dígitos. O formato é o mesmo da Evolution, então o contato é o mesmo se a empresa trocar de provedor.
  - `chatid` em `@lid` fica como JID, sem telefone.
  - Na Parte A, são descartados: grupo (`isGroup`), canal (`@newsletter`), status e transmissão (`@broadcast`), e os tipos de reação, fixação e voto em enquete.
  - `fromMe` com `wasSentByApi` vira `source "api"`, `fromMe` sem `wasSentByApi` vira `"phone"`, e o resto vira `"unknown"`.
  - Os tipos de mensagem:

    | `messageType` | Tipo no Nexo |
    |---|---|
    | `Conversation`, `ExtendedTextMessage` | texto |
    | `ImageMessage` | imagem |
    | `AudioMessage` | áudio |
    | `VideoMessage`, `PtvMessage` | vídeo |
    | `DocumentMessage` | documento |
    | `StickerMessage`, `LottieStickerMessage` | figurinha |
    | `LocationMessage`, `LiveLocationMessage` | localização |
    | `ContactMessage`, `ContactsArrayMessage` | contato |
    | qualquer outro | outro |

    O texto ou a legenda vêm em `text`.
- O fluxo de mensagem recebida é o mesmo da Evolution, compartilhado por `handleIncomingMessage`. Ele cobre:
  - não duplicar a mensagem;
  - anexar o eco ao envio pendente;
  - criar o card automático;
  - avisar a tela em tempo real;
  - pedir o download da mídia.
- O status vem de `messages_update`:
  - `Delivered` vira entregue. `Read` e `Played` viram lida.
  - Os ids vêm em `event.MessageIDs` e o estado vem em `state` (ou `event.Type`).
  - O status só avança. Na Parte A, os recibos de grupo (`GroupReceipts`) são ignorados.
- O evento `connection` muda o status da conexão. O campo `owner` traz o número conectado.
  - **Decisão técnica:** `hibernated` conta como desconectado, para o aviso aparecer.

### Saída: envio

- `POST /send/text` com `{number, text}` e `POST /send/media` com `{number, type, file, mimetype, text, docName}`. O id gravado é o `messageid` da resposta.
- O destino é o telefone em dígitos, ou o JID como está (`@lid` e, na Parte B, `@g.us`).
- A mídia vai em base64, com limite de 24 MB por arquivo (a Uazapi aceita pedidos de até 32 MB em base64). Acima disso, a mensagem falha com "Arquivo acima de 24 MB para o WhatsApp".
- **Decisão técnica:** áudio `audio/ogg` sai como mensagem de voz (`ptt`). Os outros áudios saem como `audio`.
- A trava `WHATSAPP_TEST_ALLOWLIST` vale para todos os provedores.
- O erro 429 (muitos envios) e o erro `WHATSAPP_REACHOUT_TIMELOCK` (o WhatsApp bloqueou novas conversas por um tempo) viram textos claros em pt-BR.

### Mídia recebida

O worker chama `POST /message/download` com o `messageid`, recebe um `fileURL` (válido por 2 dias), baixa o arquivo e grava no R2. O download só aceita `https`, tem limite de 100 MB e para em 60 s.

**Decisão técnica:** o áudio é pedido em MP3 (`generate_mp3: true`), que toca em qualquer celular, inclusive iPhone.

### Conexão

- **Superadmin cria:** o servidor chama `POST /instance/create` com o `admintoken`, guarda o token cifrado, gera o segredo e configura o webhook com os eventos `messages`, `messages_update` e `connection`.
  - Se configurar o webhook falhar, a instância é apagada e nada fica gravado.
  - O plano B é vincular uma instância que já existe, colando o token dela.
- **Admin conecta ou reconecta:** usa as rotas `connect` e `qr` de hoje.
  - O servidor lê `GET /instance/status`, que traz o QR atualizado enquanto está conectando.
  - Se não houver QR, chama `POST /instance/connect`, e um 409 ("já está conectando") é aceito.
  - A tela continua atualizando a cada 5 s.
- **Varredura de 3 em 3 min:**
  - confere o status de cada conexão Uazapi;
  - confere se o webhook continua ligado e com a nossa URL e, se não, liga de novo. A Uazapi desliga o webhook depois de 24 h de falhas.

## Desenho dos grupos (Parte B)

**O grupo é um contato do tipo "grupo".** **Decisão técnica:** o grupo vira um contato com `kind = 'grupo'`, sem telefone. O `waJid` é o id do grupo (`@g.us`). Assim, o que já existe funciona sem mudança:

- toda conversa continua tendo um contato;
- o cabeçalho da conversa mostra o nome do grupo;
- o envio usa `phone ?? waJid`.

**Dados (migration 0020, aditiva):**

- `contacts.kind`: `'pessoa' | 'grupo'`.
- `conversations.kind`: `'individual' | 'grupo'`.
- `messages.sender_name` e `messages.sender_jid`: quem escreveu cada mensagem do grupo.

**Regras:**

- Quem escreveu vem de `sender` e `senderName`.
- O nome do grupo vem do aviso, se vier. Se não, o grupo aparece como "Grupo do WhatsApp", e a Task 15 confere na captura real e acrescenta a consulta `POST /group/info` se precisar.
- Grupo nunca cria card.
- Grupo não aparece em Contatos nem no seletor de contato do Funil.
- Os filtros e contadores atuais da Caixa e as métricas do Painel e dos relatórios contam só `kind = 'individual'`.
- O filtro "Grupos" e o contador `grupos` mostram os grupos.
- Atribuir responsável a um grupo é recusado (422 `group_not_assignable`).
- O balão de mensagem recebida em grupo mostra quem escreveu.
- A ficha do grupo explica: "Grupo do WhatsApp. Não entra no Funil nem no Painel."
- Os grupos da Evolution continuam ignorados.

## O que fica para quem constrói

- Nomes internos de funções e arquivos novos, seguindo o padrão do pacote `@nexo/evolution`.
- O texto exato das mensagens de erro novas, em pt-BR, seguindo `CODE_MESSAGES`.

## Riscos

- **O webhook não reenvia.** O que chegar enquanto o servidor do Nexo estiver fora do ar não é reenviado pela Uazapi. Na Parte A, a rota só grava e responde, e a varredura religa o webhook. Recuperar o que se perdeu é o item 5 das Fases.
- **O formato real pode diferir da documentação.** A documentação não tem exemplo de aviso com imagem ou documento, não diz se há recibo de "entregue" em conversa individual e não diz o formato do id para baixar mídia. O teste real de sexta grava os avisos de verdade como fixtures, e o código é ajustado.
- **WhatsApp comum.** A Uazapi recomenda usar o aplicativo WhatsApp Business no número conectado. Com o WhatsApp comum, pode haver desconexões e inconsistências. O número pessoal do Matheus pode passar para o WhatsApp Business sem perder as conversas.
- **Banimento:** igual para qualquer API não oficial. O teste usa poucas mensagens, só entre os dois números do Matheus.
- **Dependência:** se o servidor da Uazapi cair, todos os clientes nele caem juntos. A Evolution continua como plano B por conexão.
- **LGPD:** as mensagens passam pelo servidor da Uazapi, e a política de dados dela não foi encontrada. Isso precisa ser lido antes de vender para clínicas.
- **Endereço público:** sem o servidor novo ou um túnel até quinta, o teste de sexta não recebe mensagens.
