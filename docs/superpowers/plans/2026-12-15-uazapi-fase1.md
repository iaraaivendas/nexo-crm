# WhatsApp pela Uazapi — Fase 1 — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Uma empresa com conexão Uazapi conversa com contatos individuais no Nexo: ela recebe, responde, manda e recebe texto e as quatro mídias, vê o status, e o admin conecta pelo QR (Parte A). Como meta, lê e responde grupos em Conversas, sem que eles entrem no Painel, no Funil ou nos contadores (Parte B). A Evolution continua funcionando igual.

**Architecture:** Cada conexão de WhatsApp passa a ter um `provider`. A entrada é um webhook por conexão, com segredo na URL e o token da instância conferido no corpo. Ele grava em `webhook_events` e enfileira em `uazapi-events`. A saída é um adaptador por provedor no envio e no download de mídia. O resto do caminho é reaproveitado: `ingestMessage`, eco do envio, `ensureAutoDeal`, status, R2, tempo real e varreduras. O cliente HTTP fica no pacote novo `@nexo/uazapi`, igual ao `@nexo/evolution`.

**Tech Stack:** Fastify 5 + Zod, BullMQ + Redis, Postgres 16 + Drizzle com RLS, React 19 + TanStack Query, Vitest e Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-whatsapp-uazapi-design.md`. A referência da API é https://docs.uazapi.com, e cada task cita a página que usa.

## Global Constraints

- Ramo `feat/uazapi-fase1`, criado a partir de `feat/visual-pipefy-telas`. A Parte B fica em `feat/uazapi-grupos`. Sem push, PR ou merge sem pedido do Matheus.
- Migrations só aditivas e geradas com `pnpm -C packages/db generate`.
- Nunca ler nem editar `.env`. Variável nova vai para o `.env.example`.
- Nenhuma dependência externa nova. `@nexo/uazapi` usa `fetch` e só entra como pacote do workspace.
- O token da instância, o `UAZAPI_ADMIN_TOKEN` e o segredo do webhook nunca vão para o navegador, para log, para mensagem de erro, para commit nem para o banco em texto puro. Isso inclui o campo `token` que a Uazapi manda em todo webhook.
- Nenhum envio real para número que não seja o segundo chip do Matheus. A trava `WHATSAPP_TEST_ALLOWLIST` (Task 6) é obrigatória antes do teste real.
- Nada muda na Evolution de produção, no fluxo da Ana (n8n) nem no Postgres da Ana. Os testes da Evolution passam sem mudança de comportamento.
- Nenhum preço aparece no produto. Textos em pt-BR com acento.
- Máquina com 8 GB: rode os testes um pacote por vez e o Playwright com `--config .pw-local.config.ts --workers=1`.
- Antes de dizer que terminou: `pnpm lint`, `pnpm typecheck` e os testes do pacote passando, com a saída mostrada.
- Commits convencionais terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Token da instância gravado ou logado.** Todo webhook da Uazapi traz `token`. Ele precisa sair do corpo antes do `insert` em `webhook_events` e nunca aparecer em `messages.raw`, em log ou em `error`. O teste fica na Task 5.
2. **Eco do envio chegando antes da resposta do envio.** A mensagem com `fromMe` e `wasSentByApi` pode chegar antes de `deliverMessage` gravar o `messageid`. Ela precisa anexar à mensagem pendente, e não criar uma segunda. O teste fica na Task 4.
3. **Webhook com o segredo certo e o token errado (ou o contrário).** Segredo de outra conexão dá 404. Token do corpo diferente dá 200 e nada gravado. O teste fica na Task 5.
4. **Webhook desligado pela Uazapi depois de 24 h de falhas.** A varredura precisa religar com a mesma URL. O teste fica na Task 8.
5. **Contato que já existe pela Evolution e passa a falar pela Uazapi.** O JID `<dígitos>@s.whatsapp.net` precisa achar o mesmo contato. O teste fica na Task 4.
6. **Grupo barulhento (Parte B).** Ele não muda nenhum número do Painel nem os contadores atuais da Caixa. O teste fica na Task 13.

---

## Mapa de arquivos

| Arquivo | Papel |
|---|---|
| `packages/db/src/schema/whatsapp-connections.ts` | `provider`, `credentialsEncrypted`, `webhookSecretEncrypted` |
| `packages/db/src/schema/webhook-events.ts` | `WebhookSource` aceita `"uazapi"` |
| `packages/shared/src/queues.ts` | `QUEUE_NAMES.uazapiEvents` |
| `packages/uazapi/` (novo) | Cliente HTTP da Uazapi |
| `apps/worker/src/messages/normalized.ts` (novo) | `NormalizedMessage` genérico |
| `apps/worker/src/messages/handle-incoming.ts` (novo) | Fluxo de mensagem recebida comum aos provedores |
| `apps/worker/src/messages/status.ts` (novo) | `applyStatus` comum |
| `apps/worker/src/uazapi/normalize.ts`, `apps/worker/src/uazapi/handlers.ts` (novos) | Avisos da Uazapi |
| `apps/worker/src/evolution/process-event.ts` | Vira `processWebhookEvent` genérico |
| `apps/worker/src/media/download.ts` | Download por provedor |
| `apps/worker/src/maintenance/connection-state.ts` | Estado e webhook por provedor |
| `apps/api/src/routes/webhooks/uazapi.ts` (novo) | Webhook por conexão |
| `apps/api/src/whatsapp/sender.ts` (novo) | Envio por provedor e trava de teste |
| `apps/api/src/routes/superadmin/connections.ts`, `apps/api/src/routes/org/connections.ts` | Criar ou vincular, QR e `provider` |
| `apps/web/src/components/superadmin/link-connection-dialog.tsx`, telas de conexão e mocks | Escolha do provedor |
| `docs/guia-uazapi.md` (novo) | Passo a passo clicável do Matheus |

---

# Parte A — conversas individuais (garantido para sexta)

### Task 1: Dados — provedor na conexão e fila da Uazapi

**Files:**
- Modify: `packages/db/src/schema/whatsapp-connections.ts`, `packages/db/src/schema/webhook-events.ts:6`, `packages/db/src/schema/messages.ts` (comentário de `raw`), `packages/shared/src/queues.ts`
- Create: `packages/db/drizzle/0019_<gerado>.sql` (`pnpm -C packages/db generate --name whatsapp_provider`)
- Test: `packages/db/test/whatsapp-provider.test.ts`

**Interfaces:**
- Produces:
  - `export type WhatsappProvider = "evolution" | "uazapi" | "meta"`.
  - As colunas `provider` (not null, default `'evolution'`), `credentialsEncrypted` (`credentials_encrypted`, nula) e `webhookSecretEncrypted` (`webhook_secret_encrypted`, nula).
  - `WebhookSource = "evolution" | "agent_api" | "uazapi"`.
  - `QUEUE_NAMES.uazapiEvents = "uazapi-events"`.

- [ ] **Step 1: Escreva os testes que falham.**
  - `"conexão nova sem provider fica como evolution"`.
  - `"conexão uazapi guarda token e segredo cifrados"`: insere com `provider: "uazapi"` e lê as duas colunas de volta.
- [ ] **Step 2: Rode e veja falhar.** Run: `pnpm -C packages/db exec vitest run test/whatsapp-provider.test.ts`. Expected: FAIL.
- [ ] **Step 3: Altere o schema, gere a migration e acrescente a fila.** O SQL gerado só pode ter `ADD COLUMN`. O comentário de `instanceName` passa a dizer "nome da instância no provedor (Evolution ou Uazapi)".
- [ ] **Step 4: Rode e veja passar.** Run: o mesmo comando, mais `pnpm -C packages/db typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): provedor na conexão de WhatsApp e fila da Uazapi`.

---

### Task 2: Pacote `@nexo/uazapi` — cliente HTTP

**Files:**
- Create: `packages/uazapi/package.json` (`@nexo/uazapi`, `exports: {".": "./src/index.ts"}`, scripts iguais aos de `packages/evolution`), `packages/uazapi/tsconfig.json`, `packages/uazapi/src/client.ts`, `packages/uazapi/src/index.ts`
- Test: `packages/uazapi/src/client.test.ts`

**Interfaces:**
- Produces:
```ts
export interface UazapiClientOptions { baseUrl: string; adminToken?: string | null; fetch?: typeof fetch; timeoutMs?: number }
export class UazapiError extends Error { readonly status: number; readonly code: string | null; readonly body: unknown } // message sem token
export type UazapiState = "disconnected" | "connecting" | "connected" | "hibernated";
export interface UazapiStatus { state: UazapiState; connected: boolean; phone: string | null; profileName: string | null; qrcode: string | null; paircode: string | null }
export type UazapiMediaType = "image" | "video" | "document" | "audio" | "ptt";
export interface UazapiMedia { type: UazapiMediaType; base64: string; mimetype: string; fileName?: string; caption?: string }
export interface UazapiClient {
  createInstance(name: string): Promise<{ token: string }>;            // admin
  getStatus(token: string): Promise<UazapiStatus>;
  connect(token: string): Promise<UazapiStatus>;                       // 409 → lê o status
  deleteInstance(token: string): Promise<void>;
  setWebhook(token: string, url: string): Promise<void>;
  getWebhook(token: string): Promise<{ enabled: boolean; url: string | null }>;
  sendText(token: string, number: string, text: string): Promise<{ waMessageId: string }>;
  sendMedia(token: string, number: string, media: UazapiMedia): Promise<{ waMessageId: string }>;
  downloadMedia(token: string, messageId: string): Promise<{ fileURL: string; mimetype: string | null }>;
}
export function createUazapiClient(opts: UazapiClientOptions): UazapiClient;
```

Valores fixados (cada um conforme a página citada da https://docs.uazapi.com):
- Cabeçalhos: `token: <token da instância>`; nas rotas de admin, `admintoken: <adminToken>`. Sempre `content-type: application/json`. O tempo padrão é 30 s.
- `createInstance`: `POST /instance/create` com `{ name, systemName: "Nexo" }` e o cabeçalho `admintoken`. Devolve o `token` da raiz da resposta (`reference/createInstance.md`). Sem `adminToken` configurado, lança `UazapiError` com status 0 e a mensagem "Uazapi sem token de administrador".
- `getStatus`: `GET /instance/status` (`reference/getInstanceStatus.md`). Mapeamento:
  - `state` vem de `instance.status`;
  - `connected` vem de `status.connected`;
  - `phone` vem de `status.jid.user`, ou `null`;
  - `profileName` vem de `instance.profileName`;
  - `qrcode` e `paircode` vêm de `instance.qrcode` e `instance.paircode`, ou `null` quando vazios.
- `connect`: `POST /instance/connect` com corpo `{}` (`reference/connectInstance.md`). Devolve o status com o `qrcode` da resposta. Um 409 não é erro: devolve `getStatus(token)`.
- `deleteInstance`: `DELETE /instance`. 200 e 202 são sucesso.
- `setWebhook`: `POST /webhook` com `{ enabled: true, url, events: ["messages","messages_update","connection"], excludeMessages: [], addUrlEvents: false, addUrlTypesMessages: false }` (`docs/collections/integrations-webhooks.md`).
- `getWebhook`: `GET /webhook`. Mapeia `enabled` e `url` conforme a resposta documentada na mesma página. Se a resposta vier como lista, usa o primeiro item.
- `sendText`: `POST /send/text` com `{ number, text }` (`reference/sendText.md`).
- `sendMedia`: `POST /send/media` com `{ number, type, file: base64, mimetype, text: caption, docName: fileName }` (`reference/sendMedia.md`). Campos sem valor não vão no corpo, e `docName` só vai com `type "document"`.
- Nas duas rotas de envio, `waMessageId` é o `messageid` da resposta. Sem ele, lança `UazapiError` com a mensagem "Uazapi não devolveu o id da mensagem".
- `downloadMedia`: `POST /message/download` com `{ id: messageId, return_base64: false, generate_mp3: true }` (`reference/downloadMessage.md`). Devolve `fileURL` e `mimetype`.
- Erros: um HTTP de erro vira `UazapiError` com `message` igual a `Uazapi respondeu ${status}`, `code` igual a `error_key` do corpo (por exemplo `WHATSAPP_REACHOUT_TIMELOCK`) ou `null`, e o corpo em `body` **sem** o campo `token`. O tempo esgotado vira status 0 com a mensagem "Uazapi não respondeu a tempo".

- [ ] **Step 1: Escreva os testes que falham.** Use o mesmo `fakeFetch` de `packages/evolution/src/client.test.ts`:
  - `"createInstance usa admintoken e devolve o token"`: espera a URL `https://srv.uazapi.com/instance/create`, o cabeçalho `admintoken: AT` e o corpo `{name:"nexo-teste", systemName:"Nexo"}`.
  - `"sendText usa o token da instância e devolve o messageid"`: espera o cabeçalho `token: T1`, o corpo `{number:"5511999990000", text:"oi"}` e o retorno `{waMessageId:"3EB0"}`.
  - `"sendMedia de documento manda docName e legenda"`.
  - `"sendMedia de imagem não manda docName"`.
  - `"getStatus mapeia estado, número e QR"`: o corpo de exemplo de `getInstanceStatus.md` dá `state "connecting"` e `qrcode` começando com `data:image/png;base64,`.
  - `"connect com 409 devolve o status"`.
  - `"setWebhook assina messages, messages_update e connection"`.
  - `"downloadMedia pede o arquivo em link e o áudio em mp3"`.
  - `"erro 500 traz o error_key e não expõe o token"`: o corpo do erro contém `token: "T1"` e `error_key: "WHATSAPP_REACHOUT_TIMELOCK"`. Espera `code === "WHATSAPP_REACHOUT_TIMELOCK"` e que `JSON.stringify(error.body)`, `error.message` e `String(error)` não contenham `"T1"`.
  - `"createInstance sem adminToken lança"`.
- [ ] **Step 2: Rode e veja falhar.** Run: `pnpm install --offline && pnpm -C packages/uazapi test`. Expected: FAIL.
- [ ] **Step 3: Implemente `createUazapiClient`** com um `call<T>(method, path, { token?, admin?, body? })` interno e `AbortSignal.timeout`, como o cliente da Evolution.
- [ ] **Step 4: Rode e veja passar.** Run: `pnpm -C packages/uazapi test && pnpm -C packages/uazapi typecheck`. Expected: PASS, 10 testes.
- [ ] **Step 5: Commit** `feat(uazapi): cliente HTTP da Uazapi` (inclua `pnpm-lock.yaml`).

---

### Task 3: Normalizador da Uazapi e formato interno genérico

**Files:**
- Create: `apps/worker/src/messages/normalized.ts`. `NormalizedMessage` sai de `evolution/normalize-message.ts`, que passa a reexportar o tipo. `ingest.ts` e `outgoing.ts` importam de `normalized.ts`.
- Create: `apps/worker/src/uazapi/normalize.ts`
- Create: `apps/worker/test/fixtures/uazapi/{texto,enviada-pelo-celular,enviada-pela-api,imagem,audio,documento,video,lid,grupo,canal,reacao,lida,conexao-desligada}.json`
- Test: `apps/worker/test/uazapi-normalize.test.ts`

**Interfaces:**
- Produces:
```ts
export type UazapiPayload = Record<string, unknown> & { EventType?: string };
export function normalizeUazapiMessage(p: UazapiPayload): NormalizedMessage | null;
export function stripInstanceToken<T>(payload: T): T; // cópia sem o campo token da raiz
```

Regras (`reference/webhooks/messages.md`):
- Lê `p.message`. Devolve `null` quando:
  - `EventType !== "messages"`;
  - falta `messageid` ou `chatid`;
  - há `isGroup`;
  - o `chatid` termina em `@newsletter` ou `@broadcast`;
  - o `messageType` é `ReactionMessage`, `PinInChatMessage` ou `PollUpdateMessage`;
  - o aviso é de edição, conforme o exemplo de edição da página.
- `waMessageId = messageid` e `sentAt = new Date(messageTimestamp)` (o valor vem em milissegundos).
- `chatid` com `@s.whatsapp.net` vira `remoteJid = chatid` e `phone` igual aos dígitos antes do `@`. Com `@lid`, vira `remoteJid = chatid` e `phone: null`.
- `fromMe` vem do aviso. `pushName` é `senderName` só nas recebidas.
- `source` é `"api"` com `fromMe && wasSentByApi`, `"phone"` com `fromMe` sem `wasSentByApi` e `"unknown"` no resto.
- Tipos:

  | `messageType` | `type` | `text` | `media` |
  |---|---|---|---|
  | `Conversation`, `ExtendedTextMessage` | `text` | `text` | — |
  | `ImageMessage` | `image` | `text` (legenda) | `{mimetype: "image/jpeg"}` |
  | `AudioMessage` | `audio` | — | `{mimetype: "audio/mpeg"}` |
  | `VideoMessage`, `PtvMessage` | `video` | `text` | `{mimetype: "video/mp4"}` |
  | `DocumentMessage` | `document` | `text` | `{mimetype: "application/octet-stream", fileName}` |
  | `StickerMessage`, `LottieStickerMessage` | `sticker` | — | `{mimetype: "image/webp"}` |
  | `LocationMessage`, `LiveLocationMessage` | `location` | — | — (`meta` com o `content`) |
  | `ContactMessage`, `ContactsArrayMessage` | `contact` | — | — (`meta` com o `content`) |
  | outro | `other` | `text` se houver | — |

  - Toda `media` leva `needsDownload: true`.
  - Se `content.mimetype` existir, ele substitui o padrão da tabela.
  - `fileName` de documento vem de `content.fileName`, ou `content.title`, ou `null`.
  - O MIME definitivo vem do download (Task 7).
- `stripInstanceToken` devolve uma cópia sem `token` na raiz, sem mudar o original.

As fixtures copiam os exemplos de https://docs.uazapi.com/reference/webhooks/messages.md, `messages_update.md` e `connection.md`. As de mídia, que a documentação não traz, seguem o mesmo envelope, com o `messageType` da tabela. Todos os números são fictícios (`5511999990000`). A Task 10 acrescenta as capturas reais.

- [ ] **Step 1: Escreva os testes que falham.**
  - `"texto recebido vira mensagem do contato"`: `type "text"`, `remoteJid "5511888888888@s.whatsapp.net"`, `phone "5511888888888"`, `source "unknown"` e `pushName` igual a `senderName`.
  - `"enviada pela API é source api"` e `"enviada pelo celular é source phone"`.
  - `"imagem pede download e traz a legenda"`.
  - `"documento traz o nome do arquivo"`.
  - `"contato só com @lid fica sem telefone"`.
  - `"grupo, canal e reação são descartados na Parte A"`: os três dão `null`.
  - `"aviso que não é de mensagem devolve null"`: com a fixture `lida`.
  - `"stripInstanceToken tira o token e não muda o original"`.
- [ ] **Step 2: Rode e veja falhar.** Run: `pnpm -C apps/worker exec vitest run test/uazapi-normalize.test.ts`. Expected: FAIL.
- [ ] **Step 3: Mova o tipo e implemente `normalize.ts`.**
- [ ] **Step 4: Rode este teste e os da Evolution.** Run: `pnpm -C apps/worker exec vitest run test/uazapi-normalize.test.ts test/normalize-message.test.ts && pnpm -C apps/worker typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): normalizador da Uazapi e formato de mensagem comum aos provedores`.

---

### Task 4: Worker — processar os avisos da Uazapi

**Files:**
- Create: `apps/worker/src/messages/handle-incoming.ts` (o miolo do laço de `handleMessagesUpsert`, com `reconcileExisting`)
- Create: `apps/worker/src/messages/status.ts` (`RANK`, `shouldApply` e `applyStatus`, saídos de `evolution/handlers/messages-update.ts`)
- Modify: `apps/worker/src/evolution/handlers/messages-upsert.ts`, `messages-update.ts`, `apps/worker/src/evolution/process-event.ts`
- Create: `apps/worker/src/uazapi/handlers.ts`
- Modify: `apps/worker/src/index.ts` (o worker da fila `uazapi-events`; `eventQueues.uazapi`; o fechamento no shutdown)
- Test: `apps/worker/test/uazapi-process.test.ts`

**Interfaces:**
- Consumes: `normalizeUazapiMessage` (Task 3); `QUEUE_NAMES.uazapiEvents` (Task 1).
- Produces:
```ts
export async function handleIncomingMessage(ctx: HandlerContext, msg: NormalizedMessage, raw: unknown): Promise<void>;
export async function applyStatus(ctx: HandlerContext, waMessageId: string, next: MessageStatus, error?: string): Promise<void>;
export async function processWebhookEvent(deps: ProcessDeps, eventId: string, handlers: Record<string, Handler>): Promise<void>;
export async function processEvolutionEvent(deps: ProcessDeps, eventId: string): Promise<void>; // = processWebhookEvent(deps, id, {...DEFAULT_HANDLERS, ...deps.handlers})
export function mapUazapiState(raw: unknown): MessageStatus | null; // Delivered→entregue; Read|Played→lida; demais→null
export const UAZAPI_HANDLERS: Record<string, Handler>; // chaves por normalizeEventName(EventType): "messages", "messages.update", "connection"
export async function processUazapiEvent(deps: ProcessDeps, eventId: string): Promise<void>;
```

Comportamento dos handlers:
- `messages`: chama `normalizeUazapiMessage`. Se vier `null`, não faz nada. Senão, chama `handleIncomingMessage(ctx, msg, payload)`. O `payload` já chega sem token (Task 5).
- `messages.update`:
  - com `type "ReadReceipt"`, aplica `mapUazapiState(state ?? event.Type)` a cada id em `event.MessageIDs`;
  - um outro `type` com um `state` mapeável faz o mesmo;
  - `GroupReceipts` e `DeletedMessage` são ignorados.
- `connection`:
  - `instance.status` igual a `connected` vira `"connected"`, com `phone: "+<dígitos de owner>"`;
  - `connecting` vira `"connecting"`;
  - `disconnected` e `hibernated` viram `"disconnected"`;
  - emite `connection.updated` quando o status muda.

O mapa de handlers é por provedor. `"messages.update"` da Uazapi nunca cai no handler da Evolution, que tem o mesmo nome.

- [ ] **Step 1: Escreva os testes que falham.** Use o padrão de `process-event.test.ts` e uma conexão `provider: "uazapi"`:
  - `"texto recebido cria contato, conversa, mensagem e card automático"`.
  - `"o mesmo aviso duas vezes não duplica a mensagem"`.
  - `"eco da API anexa ao envio pendente do CRM em vez de criar outra"`.
  - `"contato que já existe pela Evolution é reaproveitado"`: o contato tem `phone "+5511888888888"` e `waJid "5511888888888@s.whatsapp.net"`, e no fim há 1 contato.
  - `"imagem recebida enfileira o download"`.
  - `"ReadReceipt marca lida e não volta para entregue"`.
  - `"conexão desligada marca desconectada e publica"`.
  - `"hibernated conta como desconectada"`.
  - `"grupo é marcado como processado sem criar nada"`.
- [ ] **Step 2: Rode e veja falhar.** Run: `pnpm -C apps/worker exec vitest run test/uazapi-process.test.ts`. Expected: FAIL.
- [ ] **Step 3: Faça as extrações e implemente `handlers.ts` e a fila.** A extração só move código, sem mudar regra.
- [ ] **Step 4: Rode a suíte do worker.** Run: `pnpm -C apps/worker test 2>&1 | tail -30`. Expected: PASS, os testes da Evolution e os novos.
- [ ] **Step 5: Commit** `feat(worker): processa mensagens, status e conexão vindos da Uazapi`.

---

### Task 5: API — webhook da Uazapi por conexão

**Files:**
- Create: `apps/api/src/routes/webhooks/uazapi.ts`, `apps/api/src/whatsapp/webhook-secret.ts`
- Modify: `apps/api/src/app.ts` (registro), `apps/api/src/queues.ts` (`uazapiEvents`), `apps/api/src/logger.ts:5` (redige `/webhooks/uazapi/<id>/<segredo>`), `apps/api/src/routes/superadmin/health.ts:136` (fila pelo `source`)
- Test: `apps/api/test/webhook-uazapi.test.ts`, `apps/api/test/logger.test.ts` (um caso)

**Interfaces:**
- Consumes: as colunas da Task 1; `stripInstanceToken` (cópia local de 5 linhas na API, porque a API não importa do worker).
- Produces:
```ts
export function newWebhookSecret(): string;                       // 32 bytes aleatórios em base64url
export function sameSecret(a: string, b: string): boolean;        // timingSafeEqual sobre SHA-256 dos dois
uazapiEvents: Queue<EventJob>
```

Rota `POST /webhooks/uazapi/:connectionId/:secret`, com `bodyLimit` de 5 MB:
- **No `onRequest`, antes de ler o corpo:** busca a conexão com `withSuperadmin`. Responde **404** quando a conexão não existe, quando não é `provider "uazapi"`, quando não tem segredo, quando `sameSecret(secret, decrypt(webhookSecretEncrypted))` dá falso, ou quando o `connectionId` não é um UUID.
- **Depois de ler o corpo:** se `body.token` não for string ou se `sameSecret(body.token, decrypt(credentialsEncrypted))` der falso, responde **200** e não grava nada.
- **Senão:** grava em `webhook_events` com `source "uazapi"`, `event = String(body.EventType ?? "desconhecido")`, `instance = connection.instanceName`, `payload = stripInstanceToken(body)`, além de `connectionId` e `organizationId`. Enfileira em `uazapiEvents` com `jobId = row.id` e responde 200.

- [ ] **Step 1: Escreva os testes que falham.**
  - `"segredo errado → 404"`.
  - `"segredo de outra conexão → 404"`.
  - `"conexão Evolution nessa rota → 404"`.
  - `"segredo errado é recusado antes de ler o corpo (JSON quebrado → 404, não 400)"`.
  - `"token do corpo diferente → 200 e nada gravado"`.
  - `"evento válido grava sem o token e enfileira 1 job"`: `JSON.stringify(row.payload)` não contém o token, `event === "messages"` e há 1 job (`withQueues: true`).
  - `logger.test.ts`: `redactUrl("/webhooks/uazapi/abc/SEGREDO")` não contém `SEGREDO`.
- [ ] **Step 2: Rode e veja falhar.** Run: `pnpm -C apps/api exec vitest run test/webhook-uazapi.test.ts test/logger.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implemente a rota, a fila, a redação do log e o mapa `{ evolution, agent_api, uazapi }` em `health.ts`.**
- [ ] **Step 4: Rode e veja passar.** Run: `pnpm -C apps/api exec vitest run test/webhook-uazapi.test.ts test/logger.test.ts test/webhook-evolution.test.ts test/superadmin-health.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): webhook da Uazapi com segredo por conexão e token conferido`.

---

### Task 6: API — envio por provedor e trava de teste

**Files:**
- Create: `apps/api/src/whatsapp/sender.ts`
- Modify: `apps/api/src/inbox/deliver.ts` (usa `senderFor`; `failureText` geral), `apps/api/src/config.ts`, `apps/api/src/app.ts` (`app.uazapi: UazapiClient | null`; `AppDeps.uazapi?`), `apps/api/test/helpers.ts` (`uazapi: null`), `.env.example`
- Test: `apps/api/test/send-uazapi.test.ts`, `apps/api/test/config.test.ts`

**Interfaces:**
- Consumes: `UazapiClient`, `UazapiError` e `UazapiMedia` (Task 2); as colunas da Task 1.
- Produces:
```ts
// config.ts (AppConfig)
uazapi: { baseUrl: string | null; adminToken: string | null };   // UAZAPI_BASE_URL, UAZAPI_ADMIN_TOKEN
publicWebhookBaseUrl: string | null;                              // PUBLIC_WEBHOOK_BASE_URL
whatsappTestAllowlist: string[];                                  // WHATSAPP_TEST_ALLOWLIST, só dígitos
// whatsapp/sender.ts
export interface SenderConnection { provider: WhatsappProvider; instanceName: string; credentialsEncrypted: string | null }
export interface WhatsappSender {
  sendText(to: string, text: string): Promise<{ waMessageId: string }>;
  sendMedia(to: string, media: MediaToSend): Promise<{ waMessageId: string }>;
}
export const MAX_SEND_BYTES = 24 * 1024 * 1024;
export function senderFor(app: FastifyInstance, conn: SenderConnection): WhatsappSender;
export function uazapiRecipient(to: string): string; // "+55 (11) 9..." → dígitos; qualquer JID com @ fica igual
export function assertTestRecipient(allowlist: string[], to: string): void; // Error("Envio bloqueado: número fora da lista de teste")
```

Regras:
- `app.uazapi` é criado quando existe `UAZAPI_BASE_URL`, com o `adminToken` quando houver.
- `senderFor` escolhe pelo `provider`:
  - `evolution` funciona como hoje;
  - `uazapi` decifra o token e usa `app.uazapi`. Sem cliente ou sem token, lança "Uazapi não configurada para esta conexão";
  - `meta` lança "API oficial da Meta ainda não disponível".
- Conversão de mídia para a Uazapi:
  - `image`, `video` e `document` mantêm o tipo;
  - áudio com `mimetype` `audio/ogg` vira `ptt`, e os outros áudios viram `audio`;
  - um arquivo acima de `MAX_SEND_BYTES` falha com "Arquivo acima de 24 MB para o WhatsApp".
- `assertTestRecipient` roda em `deliverMessage` antes de qualquer provedor.
  - Ele compara os dígitos do destino com cada número da lista; um JID que não é `@s.whatsapp.net` conta como fora.
  - Na falha, a mensagem fica `status "falhou"` sem chamar o provedor.
- `failureText` para `UazapiError`:
  - 429 vira "Muitos envios seguidos. Tente de novo em instantes.";
  - `code === "WHATSAPP_REACHOUT_TIMELOCK"` vira "O WhatsApp bloqueou por um tempo novas conversas neste número.";
  - 401 vira "Conexão da Uazapi recusada. Avise a I.Ara.";
  - o resto vira "Não foi possível enviar pelo WhatsApp.".
  - O texto nunca leva o token.
- `.env.example` ganha, comentadas em pt-BR: `UAZAPI_BASE_URL=`, `UAZAPI_ADMIN_TOKEN=`, `PUBLIC_WEBHOOK_BASE_URL=` e `WHATSAPP_TEST_ALLOWLIST=`. O comentário da última diz: "Em desenvolvimento, só o número de teste. Vazio em produção."

- [ ] **Step 1: Escreva os testes que falham.** Use um fake de `UazapiClient` no padrão do `fakeEvolution` de `inbox.test.ts`:
  - `"texto para conversa Uazapi sai com o token da conexão e o número em dígitos"`.
  - `"áudio ogg sai como ptt e documento leva o nome"`.
  - `"arquivo acima de 24 MB falha sem chamar a Uazapi"`.
  - `"contato só com @lid envia para o @lid"`.
  - `"número fora da lista de teste não sai e fica falhou"`.
  - `"número da lista de teste sai normalmente"`.
  - `"conversa Evolution continua saindo pela Evolution"`.
  - `"erro TIMELOCK vira texto claro e sem token"`.
  - `config.test.ts`: `"WHATSAPP_TEST_ALLOWLIST vira lista de dígitos"`.
- [ ] **Step 2: Rode e veja falhar.** Run: `pnpm -C apps/api exec vitest run test/send-uazapi.test.ts test/config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implemente `sender.ts`, a config e o decorador, e troque o envio em `deliver.ts`.**
- [ ] **Step 4: Rode e veja passar.** Run: `pnpm -C apps/api exec vitest run test/send-uazapi.test.ts test/config.test.ts test/inbox.test.ts test/media.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): envio pela Uazapi por conexão e trava de número de teste`.

---

### Task 7: Worker — mídia recebida pela Uazapi

**Files:**
- Modify: `apps/worker/src/media/download.ts`, `apps/worker/src/index.ts` (o worker de mídia roda com storage; a Evolution e a Uazapi são opcionais; `cipher` entra nas deps)
- Test: `apps/worker/test/media-download.test.ts` (casos novos)

**Interfaces:**
- Consumes: `UazapiClient.downloadMedia` (Task 2); `provider` e `credentialsEncrypted` (Task 1).
- Produces:
```ts
export interface MediaDeps {
  db: Db; storage: Storage; publish: Publish; cipher: Cipher;
  evolution: { getBase64FromMediaMessage(...): Promise<{ base64: string; mimetype: string }> } | null;
  uazapi: Pick<UazapiClient, "downloadMedia"> | null;
  fetchUrl?: typeof fetchMediaUrl;
}
export class MediaRejectedError extends Error {}
export async function fetchMediaUrl(url: string, opts?: { maxBytes?: number; timeoutMs?: number; fetch?: typeof fetch }): Promise<{ body: Buffer; contentType: string | null }>;
// padrão maxBytes 100 * 1024 * 1024, timeoutMs 60_000
```

Regras:
- O `select` passa a trazer `provider` e `credentialsEncrypted` da conexão.
- Com `uazapi`:
  - chama `deps.uazapi.downloadMedia(decrypt(token), row.waMessageId)`;
  - depois baixa com `fetchMediaUrl(fileURL)`;
  - o `contentType` é o `mimetype` da Uazapi, depois o header, depois `row.mediaMime`.
- `fetchMediaUrl`:
  - um link que não é `https:` gera `MediaRejectedError("link de mídia recusado")`;
  - `content-length` acima do limite, ou um corpo lido que passa do limite, gera `MediaRejectedError("mídia acima de 100 MB")`.
- `MediaRejectedError` marca `mediaStatus "falhou"`, publica `message.updated` e retorna sem lançar. Os outros erros lançam, e o BullMQ tenta de novo.

- [ ] **Step 1: Escreva os testes que falham.**
  - `"mídia Uazapi pede o link e grava no storage"`: o fake `downloadMedia` devolve `{fileURL:"https://srv.uazapi.com/files/a.jpg", mimetype:"image/jpeg"}` e o fetch falso devolve 3 bytes. Espera `mediaStatus "pronta"` e `mediaMime "image/jpeg"`.
  - `"link http é recusado e a mídia fica falhou"`.
  - `"mídia acima do limite é recusada"`.
  - `"mídia Evolution continua usando a Evolution"`.
- [ ] **Step 2: Rode e veja falhar.** Run: `pnpm -C apps/worker exec vitest run test/media-download.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implemente.**
- [ ] **Step 4: Rode e veja passar.** Run: o mesmo comando, mais `pnpm -C apps/worker typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): mídia recebida pela Uazapi baixada para o storage`.

---

### Task 8: Conexão — criar ou vincular pela Uazapi, QR e varredura

**Files:**
- Modify: `apps/api/src/routes/superadmin/connections.ts`, `apps/api/src/routes/org/connections.ts` (`presentConnection` com `provider`; `qr()` por provedor)
- Modify: `apps/worker/src/maintenance/connection-state.ts`, `apps/worker/src/index.ts`
- Modify: `apps/web/src/components/states.tsx` (`uazapi_not_configured`, `uazapi_invalid_instance`, `uazapi_webhook_failed`, `instance_taken`)
- Test: `apps/api/test/connections.test.ts` e `apps/worker/test/connection-state.test.ts` (casos novos)

**Interfaces:**
- Consumes: `UazapiClient` (Task 2), `newWebhookSecret` (Task 5), `app.uazapi` e `config.publicWebhookBaseUrl` (Task 6).
- Produces:
  - O corpo de `POST /api/superadmin/organizations/:id/connections` vira uma união:
    - `{ provider?: "evolution", instanceName, mode: "link"|"create" }`. Sem `provider`, vale `evolution`, como hoje.
    - `{ provider: "uazapi", instanceName, mode: "create" }`.
    - `{ provider: "uazapi", instanceName, mode: "link", token: string (1..256) }`.
  - `presentConnection` devolve `provider`.
  - `checkConnectionStates(deps: { db; publish; cipher; evolution: Pick<EvolutionClient,"getConnectionState"> | null; uazapi: Pick<UazapiClient,"getStatus"|"getWebhook"|"setWebhook"> | null; webhookUrl: (connectionId: string, secret: string) => string | null })`.

Regras do superadmin com a Uazapi:
- **Pré-condições:**
  - sem `app.uazapi` ou sem `publicWebhookBaseUrl`, responde **503** `uazapi_not_configured`;
  - com `mode: "create"` sem `adminToken`, também responde **503** `uazapi_not_configured`;
  - o limite `whatsappConnections` do plano vale (403 `plan_limit`);
  - um `instanceName` já usado responde **409** `instance_taken`.
- **`create`:** chama `createInstance(instanceName)` e usa o token devolvido.
- **`link`:** chama `getStatus(token)`. Um `UazapiError` 401 ou 404 responde **422** `uazapi_invalid_instance`.
- **Depois, nos dois modos:**
  - gera o segredo e insere a conexão com `provider "uazapi"`, `credentialsEncrypted` e `webhookSecretEncrypted` cifrados;
  - o `status` é `connected` se o status da Uazapi disser isso, senão `disconnected`;
  - chama `setWebhook(token, ${base}/webhooks/uazapi/${row.id}/${secret})`.
- **Se o webhook falhar:** apaga a linha, chama `deleteInstance(token)` só no modo `create` e responde **502** `uazapi_webhook_failed`.
- **Fim:** auditoria `create_connection` ou `link_connection` com `{ provider: "uazapi", instanceName }`, sem o token. A resposta é 201 com `presentConnection(row)`.

Regras do `qr()` com a Uazapi:
- Sem `app.uazapi`, responde 503 `uazapi_not_configured`.
- Chama `getStatus(token)`.
  - **Conectada:** grava `"connected"` e o `phone` e devolve `{status:"connected", qrBase64:null}`.
  - **Com `qrcode`:** devolve `{status:"connecting", qrBase64: qrcode}`.
  - **Sem `qrcode`:** chama `connect(token)` e devolve o `qrcode` dele. Com `markConnecting`, grava `"connecting"`.
- A tela continua atualizando a cada 5 s, como hoje.

Regras da varredura:
- **Uazapi:**
  - lê o estado com `getStatus`, mapeado como na Task 4 (`hibernated` vira `"disconnected"`). Um `UazapiError` 401 ou 404 vira `"disconnected"`;
  - em seguida chama `getWebhook`. Se `enabled` for falso ou a `url` diferente de `webhookUrl(id, decrypt(secret))`, chama `setWebhook` com essa URL e registra no log do worker "webhook religado", sem a URL;
  - sem `publicWebhookBaseUrl`, pula a parte do webhook.
- **Evolution:** como hoje.
- **Meta:** pula.
- O agendamento roda quando há Evolution **ou** Uazapi.

- [ ] **Step 1: Escreva os testes que falham.** Em `connections.test.ts`, com o fake da Uazapi e `publicWebhookBaseUrl: "https://crm.exemplo.com"`:
  - `"superadmin cria conexão Uazapi: instância criada, token cifrado, webhook configurado e token fora da resposta"`.
  - `"vincular instância Uazapi com token inválido → 422"`.
  - `"Uazapi sem configuração → 503"`.
  - `"criar sem token de administrador → 503"`.
  - `"nome repetido → 409 instance_taken"`.
  - `"limite do plano vale para a Uazapi"`: 403 `plan_limit`.
  - `"webhook que falha apaga a instância criada e a conexão → 502"`.
  - `"admin pede QR de conexão Uazapi e recebe a imagem"`.
  - `"QR de conexão já conectada fecha com connected"`.
  - `"vendedor não pede QR"`.
  - Em `connection-state.test.ts`:
    - `"Uazapi desconectada vira disconnected e publica"`;
    - `"webhook desligado pela Uazapi é religado com a mesma URL"`;
    - `"conexão Meta é ignorada"`.
- [ ] **Step 2: Rode e veja falhar.** Run: `pnpm -C apps/api exec vitest run test/connections.test.ts && pnpm -C apps/worker exec vitest run test/connection-state.test.ts`. Expected: FAIL nos casos novos.
- [ ] **Step 3: Implemente.**
- [ ] **Step 4: Rode e veja passar.** Run: o mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit** `feat: criar e vincular conexão Uazapi, QR e varredura que religa o webhook`.

---

### Task 9: Telas — provedor no superadmin e em Configurações

**Files:**
- Modify: `apps/web/src/components/superadmin/link-connection-dialog.tsx`, `apps/web/src/features/connections/types.ts` (`provider`), `apps/web/src/routes/_app/configuracoes/conexoes.tsx`, `apps/web/src/mocks/router.ts`
- Test: `apps/web/e2e/conexoes-uazapi.spec.ts`

Texto e comportamento:
- O diálogo do superadmin tem o rádio "Como conectar", com três opções:
  - "Uazapi (recomendado)", marcada por padrão;
  - "Evolution (servidor próprio)";
  - "API oficial da Meta", desabilitada, com a dica "Em breve".
- Com a Uazapi marcada:
  - o campo "Nome da conexão" segue `INSTANCE_NAME_PATTERN`;
  - o botão diz "Criar conexão";
  - o link "Já tenho a instância" mostra o campo "Token da instância" (`type="password"`, `autoComplete="off"`) e troca o botão para "Vincular instância".
- Com a Evolution marcada, o formulário fica como hoje.
- Em Configurações › WhatsApp, cada conexão mostra um chip com o provedor: "Uazapi", "Evolution" ou "API oficial". O fluxo do QR não muda.
- Nos mocks, a conexão de exemplo vira `provider: "uazapi"`, e o POST do superadmin devolve a conexão sem token.

- [ ] **Step 1: Escreva os testes e2e que falham.**
  - `"superadmin cria uma conexão Uazapi"`: o rádio "Uazapi (recomendado)" está marcado e "API oficial da Meta" está desabilitado. O teste preenche o nome e clica em "Criar conexão", e o chip "Uazapi" aparece.
  - `"superadmin vincula instância Uazapi existente e o token não aparece na página"`.
  - `"admin vê o provedor e abre o QR"`.
  - `"Configurações › WhatsApp no celular não estoura a largura"`.
- [ ] **Step 2: Rode e veja falhar.** Run: `pnpm -C apps/web exec playwright test e2e/conexoes-uazapi.spec.ts --config .pw-local.config.ts --workers=1`. Expected: FAIL.
- [ ] **Step 3: Implemente.**
- [ ] **Step 4: Rode e veja passar.** Run: `pnpm -C apps/web exec playwright test e2e/conexoes-uazapi.spec.ts e2e/superadmin.spec.ts e2e/configuracoes.spec.ts --config .pw-local.config.ts --workers=1 && pnpm -C apps/web typecheck && pnpm -C apps/web test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): escolha do provedor do WhatsApp com a Uazapi`.

---

### Task 10: Guia do Matheus e validação real

**Files:**
- Create: `docs/guia-uazapi.md`
- Create: `apps/worker/test/fixtures/uazapi/real-*.json` (com os dados trocados por fictícios)
- Modify: `apps/worker/test/uazapi-normalize.test.ts`, `docs/guia-conectar-servicos.md` (link)

O guia é para o Matheus, que não é técnico. Cada passo tem um link clicável, explica o que é cada peça e traz um plano B:
1. Contratar o servidor da Uazapi (plano LITE) em https://uazapi.dev e conferir o preço na hora.
2. No painel, copiar o **endereço do servidor** e o **token de administrador**.
3. Gravar os dois no arquivo `C:\Users\Matheus\.credenciais\uazapi.env` (`UAZAPI_BASE_URL` e `UAZAPI_ADMIN_TOKEN`), nunca no chat.
4. Recomendado: no número pessoal, usar o aplicativo **WhatsApp Business**, que a Uazapi recomenda e que mantém as conversas. Explicar como migrar.
5. Avisar quando estiver pronto. A I.Ara cria a conexão pelo Nexo.

Plano B: se o painel for diferente, mandar um print sem os tokens aparecendo.

- [ ] **Step 1: Escreva `docs/guia-uazapi.md`.**
- [ ] **Step 2: Prepare o endereço público, com ok do Matheus antes.** As opções são o servidor novo da Hetzner, com deploy confirmado por ele, ou um túnel `cloudflared`, que é uma ferramenta nova e precisa de pedido e motivo. O resultado vai para `PUBLIC_WEBHOOK_BASE_URL`, configurado pelo Matheus.
- [ ] **Step 3: Configure a trava.** `WHATSAPP_TEST_ALLOWLIST` recebe só o segundo chip. Confirme que um envio para um número fictício fica `falhou` com "Envio bloqueado".
- [ ] **Step 4: Rode o roteiro com o Matheus.** Cada item é marcado com print:
  1. Criar a conexão pelo superadmin. Ela aparece com o chip "Uazapi".
  2. Como admin, conectar o número pessoal pelo QR em Configurações › WhatsApp.
  3. O segundo chip manda "oi" para o pessoal. Aparecem a conversa, o contato e o card no Funil.
  4. O Nexo responde. Chega no segundo chip, e o status vai para lida. Anote se o "entregue" aparece.
  5. Ida e volta de foto, áudio, documento (PDF) e vídeo.
  6. Uma mensagem mandada pelo celular do número pessoal aparece no Nexo uma vez só.
  7. Desligar o celular da internet por alguns minutos e ver o aviso de desconexão.
- [ ] **Step 5: Grave as capturas reais.** Exporte de `webhook_events` um evento de cada tipo, que já está sem token, troque os dados por fictícios e salve como `real-*.json`.
  - Acrescente um teste por captura e ajuste o normalizador se algum campo vier diferente: mídia, `fileName` e o id usado no download.
  - Run: `pnpm -C apps/worker exec vitest run test/uazapi-normalize.test.ts`. Expected: PASS.
- [ ] **Step 6: Rode a verificação final.** Run: `pnpm lint && pnpm typecheck && pnpm -C packages/uazapi test && pnpm -C packages/db test && pnpm -C apps/worker test && pnpm -C apps/api test && pnpm -C apps/web test`. Expected: PASS em todos, com a saída mostrada.
- [ ] **Step 7: Commit** `docs: guia da Uazapi e capturas reais do webhook`.

---

# Parte B — grupos e comunidades (meta de sexta)

**Porta de entrada:** a Parte B só começa depois que os itens 1 a 6 do roteiro da Task 10 passarem, até quinta, 17/12. Ela roda em `feat/uazapi-grupos`, criado a partir de `feat/uazapi-fase1`, e só é juntada localmente quando estiver toda verde. Se não estiver pronta na sexta de manhã, fica fora da validação e segue na semana seguinte.

**Desenho:** spec, seção "Desenho dos grupos (Parte B)".

### Task 11: Dados — tipo do contato, tipo da conversa e autor da mensagem

**Files:** `packages/db/src/schema/{contacts,conversations,messages}.ts`; `packages/db/drizzle/0020_<gerado>.sql` (`--name grupos`); Test: `packages/db/test/grupos.test.ts`

**Interfaces:**
- Produces:
  - `ContactKind = "pessoa" | "grupo"` e `contacts.kind` (not null, default `'pessoa'`).
  - `ConversationKind = "individual" | "grupo"` e `conversations.kind` (not null, default `'individual'`).
  - `messages.senderName` e `messages.senderJid`, nulos.

- [ ] **Step 1: Escreva os testes que falham.** `"contato e conversa novos são pessoa e individual"` e `"mensagem guarda quem escreveu no grupo"`.
- [ ] **Step 2: Rode e veja falhar.** Run: `pnpm -C packages/db exec vitest run test/grupos.test.ts`. Expected: FAIL.
- [ ] **Step 3: Altere o schema e gere a migration.** Ela só pode ter `ADD COLUMN`.
- [ ] **Step 4: Rode e veja passar.** Run: o mesmo comando, mais o typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): tipo de contato e de conversa e autor da mensagem para grupos`.

### Task 12: Worker — mensagens de grupo da Uazapi viram conversa de grupo

**Files:** `apps/worker/src/messages/{normalized,ingest,handle-incoming}.ts`, `apps/worker/src/uazapi/normalize.ts`; fixtures `uazapi/{grupo-texto,grupo-imagem,grupo-enviada-pela-api}.json`; Tests: `uazapi-normalize.test.ts` e `uazapi-process.test.ts` (casos novos)

**Interfaces:**
- Produces: `NormalizedMessage` ganha `group?: { jid: string; name: string | null }` e `sender?: { jid: string | null; name: string | null }`.

Regras:
- **Normalizador, com `isGroup` e `chatid` em `@g.us`:**
  - `remoteJid = chatid`, `phone: null`;
  - `group = { jid: chatid, name }`, com o nome vindo de `chat.name` ou `groupName`, se o aviso trouxer, ou `null`;
  - `sender = { jid: sender, name: senderName }`;
  - `pushName: null`.
- Canal, transmissão, reação e edição continuam descartados.
- **Com `msg.group`:**
  - o contato é achado pelo `waJid` e criado com `kind 'grupo'`, `name = group.name ?? "Grupo do WhatsApp"` e sem telefone. O nome só muda quando vier um nome novo não nulo;
  - a conversa é criada com `kind 'grupo'`;
  - a mensagem grava `senderName` e `senderJid`;
  - `ensureAutoDeal` não é chamado;
  - nenhum contato individual é criado ou alterado para o participante.

- [ ] **Step 1: Escreva os testes que falham.**
  - `"mensagem de grupo traz o grupo e quem escreveu"`.
  - `"grupo cria conversa de grupo e nenhum card"`.
  - `"duas pessoas no mesmo grupo dão uma conversa só"`.
  - `"o participante não vira contato e não muda o contato existente"`.
  - `"eco do envio para o grupo anexa ao pendente"`.
  - `"canal continua descartado"`.
- [ ] **Step 2: Rode e veja falhar.** Run: `pnpm -C apps/worker exec vitest run test/uazapi-normalize.test.ts test/uazapi-process.test.ts`. Expected: FAIL nos novos.
- [ ] **Step 3: Implemente.**
- [ ] **Step 4: Rode a suíte.** Run: `pnpm -C apps/worker test 2>&1 | tail -30`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): mensagens de grupo da Uazapi em conversa de grupo, sem card`.

### Task 13: API — grupos fora do Painel, de Contatos e dos contadores

**Files:** `apps/api/src/inbox/conversations.ts`, `apps/api/src/dashboard/queries.ts`, `apps/api/src/contacts/list.ts`, `apps/api/src/routes/org/conversations.ts`; Test: `apps/api/test/grupos.test.ts`

**Interfaces:**
- Produces:
  - `ConversationFilter` ganha `"grupos"`.
  - `conversationCounts` devolve também `grupos`.
  - A conversa ganha `kind` e a mensagem ganha `senderName`.
  - Erro 422 `group_not_assignable`.

Regras:
- Todos os filtros atuais (`todas`, `minhas`, `nao_atribuidas`, `aguardando`, `resolvidas`) e os contadores atuais (`unread` incluído) somam `kind = 'individual'`.
- `"grupos"` mostra os grupos abertos, e `grupos` conta os grupos abertos com não lidas.
- Toda métrica de `dashboard/queries.ts` que lê `conversations` soma `kind = 'individual'`, incluindo `firstResponseMedianSec`.
- `contacts/list.ts` lista só `kind = 'pessoa'`.
- Atribuir responsável a um grupo responde 422. Resolver e reabrir continuam permitidos.

- [ ] **Step 1: Escreva os testes que falham.**
  - `"grupo com não lidas não muda nenhum número do Painel"`.
  - `"grupo não entra nos contadores atuais e conta em grupos"`.
  - `"filtro grupos mostra só grupos e os outros não mostram grupos"`.
  - `"grupo não aparece em Contatos"`.
  - `"atribuir grupo → 422"`.
  - `"resolver grupo é permitido"`.
- [ ] **Step 2: Rode e veja falhar.** Run: `pnpm -C apps/api exec vitest run test/grupos.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implemente.**
- [ ] **Step 4: Rode e veja passar.** Run: `pnpm -C apps/api exec vitest run test/grupos.test.ts test/inbox.test.ts test/dashboard.test.ts test/contacts.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): grupos fora do Painel, de Contatos e dos contadores; filtro Grupos`.

### Task 14: Telas — filtro Grupos, autor no balão e ficha do grupo

**Files:** `apps/web/src/lib/search.ts`, `apps/web/src/routes/_app/caixa.tsx`, `apps/web/src/features/conversations/types.ts`, `apps/web/src/components/caixa/message-bubble.tsx`, `apps/web/src/routes/_app/caixa.$id.tsx`, `apps/web/src/components/caixa/side-panel.tsx`, `apps/web/src/components/states.tsx` (`group_not_assignable`: "Grupo não tem responsável."), `apps/web/src/mocks/router.ts`; Test: `apps/web/e2e/grupos.spec.ts`

Comportamento:
- A aba "Grupos" fica por último, com o contador `grupos`.
- O balão de mensagem recebida em grupo mostra `senderName`, ou "Participante" sem ele.
- O grupo esconde "Atribuir", no computador e no menu do celular. "Resolver" continua.
- A ficha do grupo, no painel, na folha e na aba Ficha do celular, mostra só o nome e "Grupo do WhatsApp. Não entra no Funil nem no Painel."

- [ ] **Step 1: Escreva os testes e2e que falham.**
  - `"filtro Grupos mostra o grupo e Todas não mostra"`.
  - `"mensagem do grupo mostra quem escreveu"`.
  - `"grupo não tem Atribuir"`.
  - `"ficha do grupo no celular explica que não entra no Funil"`: em 390×844, sem estourar a largura.
- [ ] **Step 2: Rode e veja falhar.** Run: `pnpm -C apps/web exec playwright test e2e/grupos.spec.ts --config .pw-local.config.ts --workers=1`. Expected: FAIL.
- [ ] **Step 3: Implemente.**
- [ ] **Step 4: Rode e veja passar.** Run: `pnpm -C apps/web exec playwright test e2e/grupos.spec.ts e2e/caixa.spec.ts e2e/interacoes.spec.ts --config .pw-local.config.ts --workers=1 && pnpm -C apps/web typecheck && pnpm -C apps/web test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): filtro Grupos, autor no balão e ficha do grupo`.

### Task 15: Validação real dos grupos

- [ ] **Step 1:** O Matheus cria um grupo só com os dois números dele.
- [ ] **Step 2: Roteiro, com print.**
  1. Uma mensagem no grupo aparece em "Grupos", com o autor, e não aparece em "Todas".
  2. O Nexo responde no grupo.
  3. Ida e volta de foto e áudio.
  4. O Painel e os contadores não mudam. Compare com o print de antes.
  5. Nenhum card novo e nenhum contato novo.
- [ ] **Step 3: Capturas reais.** Grave `real-grupo-*.json` com os dados fictícios e um teste para cada.
  - Se o nome do grupo não vier no aviso, acrescente a consulta `POST /group/info` ao criar o contato do grupo, com teste.
  - Mensagem de comunidade num formato diferente fica anotada para o próximo plano.
  - Run: `pnpm -C apps/worker exec vitest run test/uazapi-normalize.test.ts`. Expected: PASS.
- [ ] **Step 4: Rode a verificação final** da Task 10, Step 6. Junte `feat/uazapi-grupos` em `feat/uazapi-fase1` só com tudo verde.
- [ ] **Step 5: Commit** `test: capturas reais de grupo da Uazapi`.

---

## Próximos planos (fora desta fase)

- **Recuperar mensagens perdidas:** ler `GET /webhook/errors` e `POST /message/find` para buscar o que não chegou enquanto o webhook estava fora.
- **Fase 3, canais e listas:** usar o `@newsletter` para canais e `sender/simple` para listas, com intervalo, pausa e retomada.
- **Código de pareamento:** conectar pelo celular sem ler QR (`/instance/connect` com `phone`).
- **Histórico:** importar conversas antigas (`history_days`).
- **Fase 4:** API oficial da Meta.
- **Ana na Uazapi:** módulo de IA por empresa e n8n, com ok do Matheus.
