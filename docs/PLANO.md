# Nexo CRM v1 — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Colocar no ar, até 10/12/2026, o CRM multi-tenant da I.Ara em uso real pela Be essence: caixa de WhatsApp, contatos, funis editáveis com limite por plano, Ana ligada pela API de agentes, agenda com Google Calendar e painel geral.

**Architecture:** Monorepo TypeScript com três apps (web SPA, API Fastify, worker BullMQ) e dois pacotes (`db` com Drizzle + RLS, `shared` com Zod, limites de plano e tipos). Tudo que chega de fora (Evolution, n8n) é gravado bruto em `webhook_events` e processado pelo worker; a API publica mudanças por Redis pub/sub para o WebSocket. Toda rota resolve a organização pela sessão e roda dentro de `withOrg`, que seta a variável de sessão lida pelas policies de RLS.

**Tech Stack:** Node 24 LTS, pnpm + Turborepo, TypeScript strict, Biome, Vitest, Playwright · Vite + React 19 + TanStack Router/Query + Tailwind + shadcn/ui + vite-plugin-pwa · Fastify 5 + Zod + @fastify/swagger + @fastify/websocket · BullMQ + Redis 7 · Postgres 16 + Drizzle · Better Auth (organization + admin) · Cloudflare R2 (S3) · Resend · Docker Compose + Caddy (Hetzner).

**Spec:** `docs/SPEC.md` v0.4 (aprovada em 2026-12-03). Layout de referência: canvas https://claude.ai/artifact/XgpJSLRmqJuFugcPasHUiW.

## Global Constraints

- Código em `C:\dev\nexo` (fora do OneDrive). A pasta do OneDrive guarda só `docs/` e um README com o caminho.
- Node 24 LTS, pnpm, `"strict": true` em todo tsconfig, Biome para lint e formato, Vitest para unitário, Playwright para o e2e de fumaça.
- **Sem Supabase.** Postgres 16 + Drizzle; migrations versionadas e **só aditivas** (nunca `DROP` em migration da v1).
- Toda tabela de negócio tem `organization_id`, `created_at`, `updated_at`; índice em todo `organization_id` e FK; RLS com `app.organization_id` como segunda barreira.
- Toda rota da API resolve a organização pela sessão; nunca confia num `organizationId` vindo do cliente. Dado de outra organização → `404`.
- Limites por plano em código, em `packages/shared/src/plans.ts`, checados **na API** (nunca só na tela). Limite atingido → tela mostra "Disponível no plano {Nome}"; API devolve `403 { error: "plan_limit", limit: "<chave>", requiredPlan: "<plano>" }`.
- Valores dos planos (copiar daqui, não inventar): Essencial = 2 pipelines (12 etapas), 2 usuários, 1 conexão, sem API de agentes; Profissional = 5 pipelines (20 etapas), 5 usuários, 3 conexões, API de agentes; Premium = pipelines ilimitados (teto técnico 30, 30 etapas), 10 usuários, 5 conexões, API de agentes + módulo IA.
- **Nenhum preço** aparece em lugar nenhum do produto.
- Copy em português do Brasil, com acentos. Fuso exibido = fuso da organização (padrão `America/Sao_Paulo`).
- Segredos só em variáveis de ambiente. `.env` no `.gitignore`; `.env.example` versionado sem valores reais. Tokens de terceiros e `apikey` da Evolution cifrados em repouso (AES-256-GCM com `APP_ENCRYPTION_KEY`). Chaves de API guardadas como hash SHA-256.
- Nada muda na Evolution de produção, no workflow da Ana nem no Postgres da Ana sem ok do Matheus **na hora**. Em desenvolvimento, só a instância `nexo-dev`. Nunca enviar WhatsApp para número que não seja o do Matheus durante testes.
- `git push`, PR e merge só quando o Matheus pedir. Commits convencionais (`feat:`, `fix:`, `chore:`, `test:`).
- Telas de uso diário usáveis a 360 px; Painel é a rota inicial (`/`).

## Review Focus

1. **Mensagem de grupo, status ou newsletter** (`remoteJid` terminando em `@g.us`, `status@broadcast`, `@newsletter`) chega pelo webhook → deve ser ignorada sem criar contato nem conversa (teste na Task 14).
2. **Telefone em formatos variados** (com/sem `+55`, com/sem o 9º dígito, `@s.whatsapp.net`, `@lid` com `senderPn`) → sempre o mesmo contato E.164; nunca duplica (Task 14, `normalizePhone`).
3. **Evento da Ana repetido ou fora de ordem** → o card não regride de etapa; movimento manual permanece até o próximo evento mais novo (Task 25).
4. **Plano rebaixado com mais pipelines ou conexões que o limite** → nada é apagado; o excedente fica somente leitura e o card automático continua funcionando (Task 19).
5. **WhatsApp desconectado na hora de enviar** → a mensagem fica `falhou` com "Tentar de novo", não desaparece; a organização vê o aviso fixo (Task 16 na API, Task 17 na tela).

---

## Fatia 0 — Esqueleto, acesso e organizações (D1, 03/12)

### Task 1: Monorepo com os três apps e os dois pacotes

**Files:**
- Create: `C:\dev\nexo\` (raiz), `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `biome.json`, `tsconfig.base.json`, `.gitignore`, `.env.example`, `README.md`, `CLAUDE.md`
- Create: `apps/web` (gerador Vite), `apps/api` (gerador fastify-cli), `apps/worker/src/index.ts`, `packages/db/src/index.ts`, `packages/shared/src/index.ts`
- Copy: `docs/SPEC.md`, `docs/PLANO.md` da pasta do OneDrive para `C:\dev\nexo\docs\`

**Interfaces:**
- Produces: scripts raiz `pnpm dev`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm e2e` (Turborepo encadeia para cada app); alias de workspace `@nexo/db`, `@nexo/shared`.

- [ ] **Step 1:** `mkdir C:\dev\nexo && cd C:\dev\nexo && git init && pnpm init`; criar `pnpm-workspace.yaml` com `apps/*` e `packages/*`; `pnpm add -Dw turbo @biomejs/biome typescript vitest`.
- [ ] **Step 2:** `pnpm create vite apps/web --template react-ts` (React 19); `pnpm dlx fastify-cli generate apps/api --lang=ts`; criar `apps/worker`, `packages/db`, `packages/shared` com `package.json` (`"name": "@nexo/..."`), `tsconfig.json` estendendo `tsconfig.base.json` (`strict: true`, `moduleResolution: bundler`, `module: ESNext`) e `src/index.ts` exportando uma constante.
- [ ] **Step 3:** `turbo.json` com tasks `dev`, `build`, `lint`, `typecheck`, `test`; `biome.json` (formatter + linter recomendados, aspas duplas, 2 espaços); `.gitignore` com `node_modules`, `dist`, `.env*`, `!.env.example`, `.turbo`, `playwright-report`.
- [ ] **Step 4:** Escrever o teste de fumaça `packages/shared/src/index.test.ts` (`expect(APP_NAME).toBe("Nexo")`) e rodar `pnpm test`. Esperado: 1 passed.
- [ ] **Step 5:** `CLAUDE.md` a partir do modelo do kit (`C:\Users\Matheus\Downloads\kit-matheus-pacheco\kit-matheus-pacheco\templates\CLAUDE.md`): comandos exatos, estrutura, regras da seção Global Constraints deste plano. `README.md` curto. Copiar `docs/`.
- [ ] **Step 6:** `pnpm lint && pnpm typecheck && pnpm test` todos verdes. Commit: `chore: esqueleto inicial`.

### Task 2: Banco local, Drizzle e migrations

**Files:**
- Create: `docker-compose.yml` (serviços `postgres` 16-alpine porta 5432 e `redis` 7-alpine porta 6379, volumes nomeados), `packages/db/drizzle.config.ts`, `packages/db/src/client.ts`, `packages/db/src/schema/index.ts`, `packages/db/src/migrate.ts`, `packages/db/test/setup.ts`
- Modify: `.env.example` (`DATABASE_URL`, `DATABASE_URL_TEST`, `REDIS_URL`, `APP_ENCRYPTION_KEY`)

**Interfaces:**
- Produces: `createDb(url: string): Db` (Drizzle sobre `pg.Pool`); `runMigrations(url: string): Promise<void>`; scripts `pnpm --filter @nexo/db generate|migrate|studio`; `test/setup.ts` que cria o banco `nexo_test` se não existir, roda as migrations e exporta `truncateAll(db)`.

- [ ] **Step 1:** `docker compose up -d`; `pnpm --filter @nexo/db add drizzle-orm pg && add -D drizzle-kit @types/pg`.
- [ ] **Step 2:** Teste `packages/db/test/client.test.ts`: `createDb(process.env.DATABASE_URL_TEST)` executa `select 1` e retorna `1`. Rodar: falha (módulo não existe).
- [ ] **Step 3:** Implementar `client.ts`, `migrate.ts`, `drizzle.config.ts` (schema em `src/schema/*.ts`, saída `drizzle/`). Primeira migration vazia de controle (`0000_init`).
- [ ] **Step 4:** Rodar o teste: PASS. Commit: `chore: postgres e redis locais, drizzle configurado`.

### Task 3: Pacote `shared`: planos, telefone e tipos

**Files:**
- Create: `packages/shared/src/plans.ts`, `packages/shared/src/phone.ts`, `packages/shared/src/realtime.ts`, testes ao lado (`*.test.ts`)

**Interfaces:**
- Produces: `type Plan = "essencial" | "profissional" | "premium"`; `type LimitKey = "pipelines" | "stagesPerPipeline" | "users" | "whatsappConnections" | "agentApi" | "iaModule"`; `PLAN_LIMITS: Record<Plan, PlanLimits>` com os valores da seção Global Constraints (`pipelines: null` = ilimitado, `PIPELINES_HARD_CAP = 30`); `PLAN_LABELS: Record<Plan, string>` = Essencial / Profissional / Premium; `resolveLimits(plan: Plan, overrides?: Partial<PlanLimits>): PlanLimits`; `requiredPlanFor(key: LimitKey, needed: number | true): Plan | null` (menor plano que atende); `normalizePhone(input: string): string | null` (E.164 `+55...`; aceita `5551996233390`, `51996233390`, `(51) 99623-3390`, `5551996233390@s.whatsapp.net`; devolve `null` para `@g.us`, `status@broadcast`, `@newsletter`, `@lid` sem número); `type RealtimeEvent` = união discriminada por `type`: `message.created`, `message.updated`, `conversation.updated`, `deal.moved`, `connection.updated`, `appointment.updated`, `contact.updated`.

- [ ] **Step 1:** Testes: `resolveLimits("essencial").pipelines === 2`; `resolveLimits("premium").pipelines === null`; `resolveLimits("essencial", { pipelines: 4 }).pipelines === 4`; `requiredPlanFor("agentApi", true) === "profissional"`; `requiredPlanFor("pipelines", 3) === "profissional"`; `requiredPlanFor("pipelines", 40) === null`; os cinco formatos de telefone acima → `"+5551996233390"`; `normalizePhone("120363@g.us") === null`.
- [ ] **Step 2:** Rodar: FAIL. Implementar. Rodar: PASS. Commit: `feat(shared): limites por plano, normalização de telefone e eventos de tempo real`.

### Task 4: Better Auth com organizações, papéis e superadmin

**Files:**
- Create: `apps/api/src/auth.ts`, `packages/db/src/schema/auth.ts` (tabelas geradas pelo Better Auth: `user`, `session`, `account`, `verification`, `organization`, `member`, `invitation`), `packages/db/src/schema/organizations.ts` (colunas extras: `timezone`, `plan`, `limit_overrides` jsonb, `settings` jsonb), `apps/api/src/plugins/auth.ts`, `apps/api/scripts/seed-superadmin.ts`, `apps/api/test/auth.test.ts`
- Modify: `.env.example` (`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `RESEND_API_KEY`, `MAIL_FROM`, `SUPERADMIN_EMAIL`)

**Interfaces:**
- Produces: `auth` (instância Better Auth com plugins `organization` e `admin`, e-mail/senha, `sendResetPassword` e `sendInvitationEmail` via Resend, em dev imprime o link no log); rota `app.all("/api/auth/*")`; `request.session`, `request.user` (`role: "superadmin" | "user"`); `pnpm --filter @nexo/api seed:superadmin` cria/promove o usuário de `SUPERADMIN_EMAIL`.

- [ ] **Step 1:** Teste de API (Fastify `inject`): `POST /api/auth/sign-up/email` → 200; `POST /api/auth/sign-in/email` → cookie de sessão; `GET /api/me` com cookie → `{ email, role: "user" }`; sem cookie → 401.
- [ ] **Step 2:** FAIL. Instalar `better-auth`, gerar schema Drizzle com `npx @better-auth/cli generate`, migration, implementar `auth.ts` e `GET /api/me`. PASS.
- [ ] **Step 3:** Seed do superadmin e teste de que `role === "superadmin"` após o seed. Commit: `feat(api): autenticação, organizações e papéis com Better Auth`.

### Task 5: Casca do web app, login e PWA

**Files:**
- Create: `apps/web/src/routes/__root.tsx`, `routes/login.tsx`, `routes/convite.$token.tsx`, `routes/recuperar-senha.tsx`, `routes/_app.tsx` (layout autenticado com a navegação), `routes/_app/index.tsx` (Painel, placeholder), `routes/_app/caixa.tsx`, `funil.tsx`, `contatos.tsx`, `agenda.tsx`, `relatorios.tsx`, `configuracoes.tsx`, `src/lib/auth-client.ts`, `src/lib/api.ts`, `src/components/app-nav.tsx`, `apps/web/e2e/login.spec.ts`
- Modify: `apps/web/vite.config.ts` (proxy `/api` e `/ws` → `localhost:3000`, `vite-plugin-pwa` com manifest pt-BR, nome "Nexo CRM", `display: standalone`, ícones)

**Interfaces:**
- Consumes: rotas `/api/auth/*`, `/api/me` da Task 4.
- Produces: `apiFetch<T>(path, init?)` (inclui cookies, lança `ApiError { status, body }`); `useMe()` (TanStack Query); navegação na ordem: Painel, Caixa, Funil, Contatos, Agenda, Relatórios, Configurações; identidade visual do canvas (paleta `#F6F4EF` papel, `#1B2A2E` tinta, `#14262B` nav, `#0E6E63` destaque; fontes IBM Plex Sans / Fraunces / IBM Plex Mono).

- [ ] **Step 1:** `pnpm --filter web add @tanstack/react-router @tanstack/react-query tailwindcss @tailwindcss/vite better-auth && pnpm dlx shadcn@latest init`; componentes shadcn: button, input, label, card, dialog, dropdown-menu, badge, tabs, sheet, toast.
- [ ] **Step 2:** Playwright `login.spec.ts`: abre `/`, é redirecionado para `/login`, entra com o superadmin do seed, vê o título "Painel" e os sete itens da navegação. Rodar: FAIL.
- [ ] **Step 3:** Implementar rotas, layout (nav lateral escura no desktop, barra inferior no celular), páginas placeholder com `<h1>`. PASS.
- [ ] **Step 4:** `pnpm build` gera `manifest.webmanifest` e service worker. Commit: `feat(web): casca do app, login e PWA`.

### Task 6: Contexto de organização e RLS

**Files:**
- Create: `packages/db/src/with-org.ts`, `packages/db/drizzle/0002_rls.sql` (migration SQL manual), `apps/api/src/plugins/org-context.ts`, `apps/api/src/lib/errors.ts`, `packages/db/test/rls.test.ts`, `apps/api/test/isolation.test.ts`

**Interfaces:**
- Produces: `withOrg<T>(db: Db, organizationId: string, fn: (tx: Db) => Promise<T>): Promise<T>` (transação com `SET LOCAL app.organization_id = $1`); `withSuperadmin(db, fn)` (`SET LOCAL app.bypass_rls = 'on'`); preHandler `requireOrg` que lê `session.activeOrganizationId`, carrega `request.org: { id, slug, plan, limits: PlanLimits, timezone }` e `request.membership: { role }`; `requireRole("admin")`; `NotFound()`, `PlanLimitError(limit, requiredPlan)`; helper de migration `enableRls(table)` que cria a policy `organization_id = current_setting('app.organization_id')::uuid OR current_setting('app.bypass_rls', true) = 'on'`.

- [ ] **Step 1:** Teste de RLS com uma tabela de exemplo (`contacts` já com schema mínimo: id, organization_id, name, phone): dentro de `withOrg(A)` o `select` não vê linha da org B; `insert` com `organization_id` B dentro de `withOrg(A)` falha. Teste de API: usuário membro de A acessa `GET /api/contacts/:idDaOrgB` → 404.
- [ ] **Step 2:** FAIL. Implementar `with-org.ts`, migration RLS, plugin, erros. PASS. Commit: `feat: isolamento por organização com RLS`.

### Task 7: Superadmin cria organização, convida admin e "entra como"

**Files:**
- Create: `apps/api/src/routes/superadmin/organizations.ts`, `packages/db/src/schema/audit-log.ts`, `apps/api/src/lib/audit.ts`, `apps/web/src/routes/_app/superadmin/organizacoes.tsx`, `apps/web/src/routes/_app/superadmin/organizacoes.$id.tsx`, `apps/api/test/superadmin-orgs.test.ts`

**Interfaces:**
- Consumes: `auth.api.createOrganization`, `auth.api.createInvitation`, plugin `admin` (`impersonateUser`).
- Produces: `POST /api/superadmin/organizations { name, slug, timezone, plan, adminEmail }` → cria a organização, convite `admin`, e-mail; `PATCH /api/superadmin/organizations/:id { plan?, limitOverrides? }`; `GET /api/superadmin/organizations` (lista com plano, estado da conexão e último evento, preenchidos nas Tasks 11/13); `POST /api/superadmin/organizations/:id/enter` (define `activeOrganizationId` + registra `audit_log { actorUserId, action: "enter_org", organizationId }`); `audit(db, { actorUserId, impersonatedBy?, action, organizationId, data })`.

- [ ] **Step 1:** Testes: não-superadmin → 403; criação devolve 201 e gera `invitation` com `role: "admin"`; aceitar convite via `/api/auth/organization/accept-invitation` deixa o usuário membro **só** daquela organização; `enter` grava `audit_log`.
- [ ] **Step 2:** FAIL → implementar rotas + telas (lista, formulário com seletor de plano em `PLAN_LABELS`, botão "Entrar como"). PASS. Commit: `feat: superadmin cria organizações e entra como`.

### Task 8: Configurações › Time

**Files:**
- Create: `apps/api/src/routes/org/members.ts`, `apps/web/src/routes/_app/configuracoes/time.tsx`, `apps/api/test/members.test.ts`
- Modify: `apps/web/src/routes/_app/configuracoes.tsx` (sub-navegação: Time, Funis, Conexões, Agenda, Minha conta, Organização)

**Interfaces:**
- Produces: `GET /api/org/members`; `POST /api/org/invitations { email, role: "admin" | "usuario" }` (checa `limits.users` contando membros ativos + convites pendentes → `PlanLimitError("users")`); `PATCH /api/org/members/:id { active }`; `GET/PATCH /api/org { name, logo, timezone }` (admin) e tela Configurações › Organização com o plano atual **só leitura** ("Plano: Premium").

- [ ] **Step 1:** Testes: `usuario` tenta convidar → 403; admin convida o 3º usuário numa organização Essencial → `403 plan_limit` com `requiredPlan: "profissional"`; desativar membro impede login naquela organização.
- [ ] **Step 2:** FAIL → implementar; na tela, o botão "Convidar" permanece visível e abre o diálogo "Disponível no plano Profissional" quando a API devolve `plan_limit`. PASS. Commit: `feat: time da organização com convites e limite do plano`.

### Task 9: CI

**Files:**
- Create: `.github/workflows/ci.yml` (Postgres e Redis como services; `pnpm install --frozen-lockfile`, `lint`, `typecheck`, `test`, `build`; e2e de fumaça em job separado com `playwright install --with-deps`)

- [ ] **Step 1:** Criar o workflow; rodar localmente `pnpm lint && pnpm typecheck && pnpm test && pnpm build` para confirmar. Commit: `chore: CI com lint, typecheck, testes e e2e`.

## Fatia 1 — Conexão de WhatsApp (D2, 04/12)

### Task 10: Cliente da Evolution API

**Files:**
- Create: `apps/api/src/evolution/client.ts`, `apps/api/src/evolution/types.ts`, `apps/api/src/evolution/client.test.ts`
- Modify: `.env.example` (`EVOLUTION_BASE_URL`, `EVOLUTION_GLOBAL_APIKEY`, `EVOLUTION_WEBHOOK_SECRET`)

**Interfaces:**
- Produces: `createEvolutionClient({ baseUrl, apiKey, fetch? })` com `getConnectionState(instance): Promise<"open" | "close" | "connecting">`, `getQrCode(instance): Promise<{ base64: string }>`, `createInstance(name): Promise<{ instance, apikey }>`, `sendText(instance, to: string, text: string): Promise<{ waMessageId: string }>`, `sendMedia(instance, to, { mediatype: "image" | "document" | "audio", mimetype, fileName?, caption?, mediaBase64 }): Promise<{ waMessageId }>`, `getBase64FromMediaMessage(instance, message): Promise<{ base64, mimetype }>`, `setInstanceWebhook(instance, { url, events })`. Erros → `EvolutionError { status, body }`.

- [ ] **Step 1:** Testes com `fetch` falso: cada método chama o path certo (`/instance/connectionState/:i`, `/instance/connect/:i`, `/instance/create`, `/message/sendText/:i`, `/message/sendMedia/:i`, `/chat/getBase64FromMediaMessage/:i`, `/webhook/set/:i`) com header `apikey`; 401 vira `EvolutionError`.
- [ ] **Step 2:** FAIL → implementar → PASS. Commit: `feat(api): cliente da Evolution API`.

### Task 11: Conexões: vincular instância, ver estado, QR

**Files:**
- Create: `packages/db/src/schema/whatsapp-connections.ts`, `packages/db/src/crypto.ts`, `apps/api/src/routes/org/connections.ts`, `apps/api/src/routes/superadmin/connections.ts`, `apps/web/src/routes/_app/configuracoes/conexoes.tsx`, testes

**Interfaces:**
- Produces: `encrypt(plain): string` / `decrypt(cipher): string` (AES-256-GCM, chave `APP_ENCRYPTION_KEY`); `POST /api/superadmin/organizations/:id/connections { instanceName, mode: "link" | "create" }` (checa `limits.whatsappConnections`); `GET /api/org/connections` → `[{ id, instanceName, phone, profileName, status, lastEventAt }]`; `POST /api/org/connections/:id/connect` → `{ qrBase64 }` (admin); `GET /api/org/connections/:id/qr` (renova).

- [ ] **Step 1:** Testes: vincular segunda conexão numa org Essencial → `403 plan_limit`; `apikey` da instância nunca aparece em resposta; `encrypt/decrypt` ida e volta.
- [ ] **Step 2:** FAIL → implementar + tela Conexões (cartão por número com estado, QR em diálogo renovado a cada 20 s enquanto `connecting`). PASS. Commit: `feat: conexões de WhatsApp com QR`.

### Task 12: Webhook da Evolution: gravar bruto e enfileirar

**Files:**
- Create: `packages/db/src/schema/webhook-events.ts`, `apps/api/src/routes/webhooks/evolution.ts`, `apps/api/src/queues.ts`, `apps/api/test/webhook-evolution.test.ts`, `apps/api/test/fixtures/evolution/*.json` (connection.update, qrcode.updated, messages.upsert texto/imagem/áudio/documento/figurinha/localização/contato/grupo/status, messages.update, send.message, contacts.update)

**Interfaces:**
- Produces: `POST /webhooks/evolution/:secret` (`secret === EVOLUTION_WEBHOOK_SECRET`, senão 404) → localiza a conexão por `payload.instance` (+ confere `payload.apikey` quando presente); desconhecida → 200 e descarta com log; conhecida → `insert webhook_events { source: "evolution", connectionId, event, instance, payload, receivedAt }` e `queues.evolutionEvents.add(eventId)`; responde 200 em < 100 ms. `queues` exporta `evolutionEvents`, `agentEvents`, `mediaDownload`, `googleSync`, `googlePoll` (BullMQ, conexão `REDIS_URL`).

- [ ] **Step 1:** Testes: segredo errado → 404; instância desconhecida → 200 e zero linhas; instância conhecida → 1 linha em `webhook_events` e 1 job na fila (Redis de teste).
- [ ] **Step 2:** FAIL → implementar → PASS. Commit: `feat: webhook da Evolution grava bruto e enfileira`.

### Task 13: Worker: estado da conexão, tempo real e tela de Saúde

**Files:**
- Create: `apps/worker/src/index.ts` (workers BullMQ), `apps/worker/src/evolution/process-event.ts`, `apps/worker/src/evolution/handlers/connection.ts`, `apps/api/src/realtime/publish.ts`, `apps/api/src/realtime/ws.ts`, `apps/web/src/lib/realtime.ts`, `apps/api/src/routes/superadmin/health.ts`, `apps/web/src/routes/_app/superadmin/saude.tsx`, testes

**Interfaces:**
- Produces: `processEvolutionEvent(db, eventId)` despacha por `event`; `publish(orgId, event: RealtimeEvent)` (Redis `PUBLISH nexo:org:<id>`); WS em `GET /ws` autenticado pelo cookie, assina o canal da organização ativa e repassa JSON; hook `useRealtime(onEvent)` no web com reconexão; `GET /api/superadmin/health` → últimos 200 `webhook_events` com `error`, `POST /api/superadmin/health/reprocess/:eventId`. Marca `processedAt` ou `error` em cada evento.

- [ ] **Step 1:** Testes: `CONNECTION_UPDATE state=open` → conexão `status: "connected"`, `lastEventAt` atualizado, `publish` chamado com `connection.updated`; handler que lança → `error` gravado e job não re-lança (não derruba o worker); reprocessar limpa `error` e reenfileira.
- [ ] **Step 2:** FAIL → implementar → PASS. Banner fixo "WhatsApp desconectado" no layout quando alguma conexão não está `connected`. Commit: `feat: worker de eventos, tempo real e saúde`.
- [ ] **Step 3 (manual, com o Matheus):** criar `nexo-dev` na Evolution da VPS, webhook **por instância** apontando para um túnel local (`cloudflared tunnel --url http://localhost:3000`), ler o QR com o celular dele, confirmar `connected` na tela. Registrar no diário se `SEND_MESSAGE` chega para envios pela API (premissa da Task 15).

## Fatia 2 — Caixa de conversas (D3, 05/12)

### Task 14: Mensagens recebidas: normalizar, contato, conversa, linha do tempo

**Files:**
- Create: `packages/db/src/schema/contacts.ts`, `conversations.ts`, `messages.ts`, `timeline-events.ts`, `apps/worker/src/evolution/normalize-message.ts`, `apps/worker/src/evolution/handlers/messages-upsert.ts`, `apps/worker/src/media/download.ts`, `apps/api/src/storage/r2.ts`, testes com as fixtures da Task 12
- Modify: `.env.example` (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`)

**Interfaces:**
- Produces: `normalizeMessage(payload): NormalizedMessage | null` → `{ waMessageId, remoteJid, phone: string | null, fromMe, pushName, type: "text" | "image" | "audio" | "video" | "document" | "sticker" | "location" | "contact" | "other", text, media?: { mimetype, fileName?, needsDownload: true }, sentAt, source: "phone" | "api" | "unknown" }`; `null` para grupo/status/newsletter. `upsertContactFromMessage(tx, orgId, msg)` (único por `(organization_id, phone)`; sem phone, por `wa_jid`); `upsertConversation(tx, ...)` (reabre `resolvida`, incrementa `unread`); `insertMessage` idempotente por `(connection_id, wa_message_id)`; `timeline_events { type: "message" }`; job `mediaDownload(messageId)` baixa base64 pela Evolution e grava em R2 `org/<orgId>/media/<messageId>` (`putObject`, `getSignedUrl(key, 15 min)`).

- [ ] **Step 1:** Testes: fixture texto → contato criado com `+55...`, conversa `aberta`, mensagem `type: "text"`, `publish(message.created)`; mesma fixture duas vezes → 1 mensagem; fixtures grupo/status/newsletter → nada criado; imagem → mensagem com `media.needsDownload` e job `mediaDownload`; conversa `resolvida` recebe mensagem → volta a `aberta`.
- [ ] **Step 2:** FAIL → implementar → PASS. Commit: `feat: mensagens recebidas viram contato, conversa e linha do tempo`.

### Task 15: Mensagens enviadas de fora do CRM e estados de entrega

**Files:**
- Create: `apps/worker/src/evolution/handlers/send-message.ts`, `handlers/messages-update.ts`, testes

**Interfaces:**
- Produces: regra de autor para `fromMe`: se o `waMessageId` já existe com autor `user:<id>` (enviada pelo CRM, Task 16) → só atualiza estado; senão, se o evento é `SEND_MESSAGE` (envio pela API) e a organização tem agente ativo → `agent:<agentId>`; senão → `team_phone`. `MESSAGES_UPDATE` mapeia `status` da Evolution (`SERVER_ACK` → enviada, `DELIVERY_ACK` → entregue, `READ` → lida, erro → falhou) e publica `message.updated`.

- [ ] **Step 1:** Testes para os três autores e para cada estado. FAIL → implementar → PASS. Commit: `feat: autoria de mensagens do celular e da Ana; estados de entrega`.
- [ ] **Step 2:** Validar com `nexo-dev`: mandar uma mensagem do celular do Matheus para o próprio número de teste e um envio pela API; conferir autor. Se `SEND_MESSAGE` não vier, trocar a regra para `source === "api"` do `MESSAGES_UPSERT` e anotar em `docs/DIARIO.md`.

### Task 16: Enviar mensagens pela caixa

**Files:**
- Create: `apps/api/src/routes/org/conversations.ts`, `apps/api/src/routes/org/messages.ts`, `apps/api/src/plugins/rate-limit.ts`, testes

**Interfaces:**
- Consumes: `createEvolutionClient` (Task 10), `putObject` (Task 14).
- Produces: `GET /api/org/conversations?filter=todas|minhas|nao_atribuidas|resolvidas&q=` (ordem `lastMessageAt desc`, `unread`, último trecho); `GET /api/org/conversations/:id/messages?before=` (paginação 50); `POST /api/org/conversations/:id/messages` multipart ou JSON `{ text }` | `{ file }` → insere `messages { author: "user:<id>", status: "enviando" }`, chama a Evolution, grava `waMessageId`, `status: "enviada"`; falha → `status: "falhou", error`; `POST /api/org/messages/:id/retry`; `PATCH /api/org/conversations/:id { assignedTo?, status? }` (timeline `atribuicao`); rate limit 30 envios/min por usuário. Conversa cujo card está em atendimento da IA (campo `conversations.ai_handling`, preenchido na Task 26) → `409 ai_handling`.

- [ ] **Step 1:** Testes: envio de texto grava a mensagem antes de chamar a Evolution (ordem verificada por spy); Evolution 500 → `falhou` e mensagem continua listada; `retry` reenvia; `ai_handling` → 409; filtro `minhas` só devolve atribuídas ao usuário.
- [ ] **Step 2:** FAIL → implementar → PASS. Commit: `feat: enviar mensagens, atribuir e resolver conversas`.

### Task 17: Caixa (desktop e celular)

**Files:**
- Create: `apps/web/src/routes/_app/caixa.tsx` (lista), `caixa.$id.tsx` (conversa), `src/components/caixa/conversation-list.tsx`, `message-bubble.tsx`, `composer.tsx`, `media-view.tsx`, `src/lib/notify.ts` (som + badge no título), `apps/web/e2e/caixa.spec.ts`

**Interfaces:**
- Consumes: rotas da Task 16, `useRealtime` (Task 13).
- Produces: três colunas ≥ 1024 px (lista / conversa / painel lateral da Task 18), telas separadas abaixo disso; chips de autor "Ana" (verde) e "Celular da clínica"; estado da mensagem com ícones e "Tentar de novo"; compositor desabilitado com o texto exato **"Ana está atendendo esta conversa. Você poderá responder quando ela passar o bastão para a equipe."** quando `conversation.aiHandling`; som (`/sounds/new-message.mp3`) e badge `(n) Nexo` em `message.created` de entrada.

- [ ] **Step 1:** Playwright: com uma mensagem inserida via API de teste, a lista mostra o contato e o contador; abrir a conversa zera o contador; enviar texto mostra a bolha com estado "enviando" → "enviada" (mock da Evolution em `E2E=1`).
- [ ] **Step 2:** FAIL → implementar → PASS (desktop e viewport 360×740). Commit: `feat(web): caixa de conversas`.

### Task 18: Painel lateral: ficha e card sem sair da conversa

**Files:**
- Create: `apps/web/src/components/caixa/side-panel.tsx`, `apps/api/src/routes/org/contacts.ts` (`GET/PATCH /api/org/contacts/:id`), testes

**Interfaces:**
- Consumes: deals e stages da Task 19 (o painel mostra o card quando existir; até lá só a ficha).
- Produces: edição inline de nome, e-mail, tags, observações e `fields` fixos do módulo IA (procedimento, unidade, temperatura) quando a organização tem agente; seletor de etapa e responsável do card; botão "Criar agendamento" (Task 29) pré-preenchido.

- [ ] **Step 1:** Teste de API: `PATCH` de contato de outra organização → 404; `PATCH { tags }` grava `timeline_events { type: "edicao" }`. FAIL → implementar → PASS. Commit: `feat: painel lateral da conversa`.

## Fatia 3 — Funis, planos e contatos (D4, 06/12)

### Task 19: Pipelines, etapas e cards no banco; limites; card automático

**Files:**
- Create: `packages/db/src/schema/pipelines.ts`, `stages.ts`, `deals.ts`, `apps/api/src/lib/plan-guard.ts`, `apps/api/src/routes/org/pipelines.ts`, `apps/api/src/routes/org/deals.ts`, `packages/db/src/seeds/pipeline-ra15.ts`, testes
- Modify: `apps/worker/src/evolution/handlers/messages-upsert.ts` (chamar `ensureAutoDeal`)

**Interfaces:**
- Produces: `assertPlanLimit(org, key, currentCount)` → lança `PlanLimitError`; `POST /api/org/pipelines { name }` (admin; conta pipelines não arquivados); `PATCH /api/org/pipelines/:id { name?, isDefault?, autoCreateDeals?, archivedAt? }`; `PUT /api/org/pipelines/:id/stages [{ id?, name, key, color, order, kind: "open" | "won" | "lost", isInitial }]` (limite `stagesPerPipeline`; etapa referenciada por `agents.stage_map` não pode ser removida → `409 stage_in_use`); `GET /api/org/pipelines` inclui `readOnly: true` nos que excedem o limite atual (os mais novos primeiro); `POST /api/org/deals`, `PATCH /api/org/deals/:id { stageId?, pipelineId?, title?, value?, assignedTo?, tags?, fields? }` (timeline `etapa`, `publish(deal.moved)`); `GET /api/org/deals?pipelineId&assignedTo&tag&stageId&from&to&q`; `ensureAutoDeal(tx, orgId, contactId, conversationId)` cria o card na etapa inicial do pipeline padrão quando `autoCreateDeals`; `seedPipelineRa15(tx, orgId)` cria "Atendimento Ana" com as oito etapas (`novo`, `informado`, `qualificado`, `pre_reservado`, `confirmado`, `pos_atendimento`, `no_show`, `inativo`), padrão e com card automático.

- [ ] **Step 1:** Testes: 3º pipeline no Essencial → `403 plan_limit requiredPlan: "profissional"`; rebaixar org de Premium (4 pipelines) para Essencial → `GET` devolve os 4, dois com `readOnly`, `PATCH` neles → 403 `read_only`, card automático continua criando no padrão; mover card de pipeline grava timeline com origem e destino; remover etapa usada por agente → 409; seed RA-15 cria 8 etapas e `isInitial` em `novo`.
- [ ] **Step 2:** FAIL → implementar → PASS. Commit: `feat: pipelines, etapas, cards e limites por plano`.

### Task 20: Configurações › Funis

**Files:**
- Create: `apps/web/src/routes/_app/configuracoes/funis.tsx`, `src/components/funis/stage-editor.tsx`, `src/components/plan-limit-dialog.tsx`

**Interfaces:**
- Produces: lista de pipelines com "{n} de {limite} pipelines do plano {Nome}" (ou "ilimitados"), botão "Novo pipeline" sempre visível; `PlanLimitDialog` reutilizável com título "Disponível no plano {Nome}" e texto "Peça ao responsável pela sua conta para mudar o plano." (sem preço); editor de etapas com arrastar para reordenar, cor, tipo, inicial, cadeado nas etapas usadas por agente com tooltip "Usada pela Ana. Pode renomear, não apagar."

- [ ] **Step 1:** Playwright: numa org Essencial com 2 pipelines, clicar "Novo pipeline" abre o diálogo e a lista continua com 2. FAIL → implementar → PASS. Commit: `feat(web): configuração de funis com limite do plano`.

### Task 21: Kanban

**Files:**
- Create: `apps/web/src/routes/_app/funil.tsx`, `src/components/funil/board.tsx`, `column.tsx`, `deal-card.tsx`, `move-deal-menu.tsx`, `filters.tsx`
- Deps: `@dnd-kit/core`, `@dnd-kit/sortable`

**Interfaces:**
- Consumes: rotas da Task 19; `useRealtime` (`deal.moved`).
- Produces: seletor de pipeline, colunas com contagem e soma em R$, filtros (responsável, tag, etapa, período) e busca; card com título, contato, valor, responsável, tags, campos escolhidos, "há {tempo}" da última interação, chips "Ana" / "Handoff → {destino}"; arrastar move (otimista, reverte em erro); no celular, colunas roláveis e menu "Mover para…"; clique abre `/caixa/:conversationId`.

- [ ] **Step 1:** Playwright: arrastar um card da coluna "Novo" para "Informado" chama `PATCH` e a coluna destino mostra o card após recarregar. FAIL → implementar → PASS. Commit: `feat(web): kanban do funil`.

### Task 22: Contatos: lista, ficha e linha do tempo

**Files:**
- Create: `apps/web/src/routes/_app/contatos.tsx`, `contatos.$id.tsx`, `src/components/contatos/timeline.tsx`, `apps/api/src/routes/org/contacts.ts` (ampliar: `GET /api/org/contacts?q&tag&stageId&origin`, `POST /api/org/contacts`, `GET /api/org/contacts/:id/timeline`, `POST /api/org/contacts/:id/conversations` → cria/abre conversa na conexão padrão)

- [ ] **Step 1:** Testes de API: busca por `9623` acha `+5551996233390`; criar contato duplicado por telefone → 409 com o id existente; timeline devolve mensagens agrupadas por conversa, etapas, agendamentos, atribuições e edições em ordem decrescente.
- [ ] **Step 2:** FAIL → implementar API e telas (ficha em três colunas no desktop, seção "Identificado pela Ana" com os campos fixos). PASS. Commit: `feat: contatos com ficha e linha do tempo`.

## Fatia 4 — API de agentes: Ana (D5, 07/12)

### Task 23: Agentes e chaves de API

**Files:**
- Create: `packages/db/src/schema/agents.ts`, `api-keys.ts`, `apps/api/src/routes/superadmin/agents.ts`, `apps/api/src/lib/api-keys.ts`, `apps/web/src/routes/_app/superadmin/organizacoes.$id.agentes.tsx`, testes

**Interfaces:**
- Produces: `generateApiKey(): { plain: "nexo_" + 40 chars base62, prefix: 12 primeiros, hash: sha256 }`; `POST /api/superadmin/organizations/:id/agents { name, pipelineId, stageMap: Record<string, string /* stage.key */>, fieldMap: Record<string, string> }` → `assertPlanLimit(org, "agentApi", true)` (Essencial → `403 plan_limit requiredPlan: "profissional"`); `POST .../agents/:agentId/keys` → devolve `plain` **uma vez**; `DELETE .../keys/:keyId` (revoga); `authenticateApiKey(db, plain): Promise<{ orgId, agentId } | null>` (hash, não revogada, atualiza `lastUsedAt`). Mapa padrão da Ana: `{ novo: "novo", informado: "informado", qualificado: "qualificado", pre_reservado: "pre_reservado", confirmado: "confirmado", pos_atendimento: "pos_atendimento", no_show: "no_show", inativo: "inativo" }`.

- [ ] **Step 1:** Testes: criar agente no Essencial → 403 `plan_limit`; no Profissional → 201; a chave em texto puro não é recuperável depois (`GET` devolve só `prefix`); chave revogada não autentica.
- [ ] **Step 2:** FAIL → implementar → PASS. Commit: `feat: agentes e chaves de API (a partir do Profissional)`.

### Task 24: `POST /api/v1/agent/leads`

**Files:**
- Create: `packages/shared/src/agent-api.ts` (`AgentLeadEventSchema`), `apps/api/src/routes/v1/agent-leads.ts`, testes

**Interfaces:**
- Produces: `AgentLeadEventSchema = z.object({ event_id: z.string().min(1), telefone: z.string(), status_funil: z.string(), atualizado_em: z.string().datetime(), nome?: string, procedimento?: string, unidade?: string, temperatura?: "frio" | "morno" | "quente", origem?: string, campanha?: string, em_handoff?: boolean, handoff?: { tipo?: string, motivo?: string, destino?: string }, pre_reserva?: string, opt_in_followup?: boolean, campos?: Record<string, unknown> })`; rota com header `Authorization: Bearer <chave>`: sem/inválida → 401; agente inativo ou plano sem `agentApi` → 403; payload inválido → 422 com os erros do Zod; válido → `insert webhook_events { source: "agent_api", agentId, event: "lead.upsert", payload }` + `queues.agentEvents.add(eventId)` → `202 { received: true, event_id }` em < 300 ms. Registrada no OpenAPI (`/api/docs`).

- [ ] **Step 1:** Testes para 401, 403 (Essencial), 422 (`telefone` ausente), 202 com linha gravada e job enfileirado; `event_id` repetido → ainda 202 (idempotência é no worker).
- [ ] **Step 2:** FAIL → implementar → PASS. Commit: `feat: endpoint da API de agentes`.

### Task 25: Worker aplica o evento da Ana no card

**Files:**
- Create: `apps/worker/src/agent/apply-lead-event.ts`, `packages/db/src/schema/conversations.ts` (coluna `ai_handling boolean default false`), `packages/db/src/schema/deals.ts` (colunas `handoff jsonb`, `agent_updated_at timestamptz`, `last_agent_event_id text`), testes

**Interfaces:**
- Consumes: `normalizePhone`, `ensureAutoDeal`, `publish`.
- Produces: `applyAgentLeadEvent(db, eventId)`: autentica agente/organização a partir do evento; `normalizePhone(telefone)` nulo → `error: "telefone inválido"`; contato por telefone (cria se não existe, `origin: "agent"`); card do contato no `agent.pipelineId` (cria com `origin: "agent"` se não existe); **idempotência**: se `webhook_events` já tem `processedAt` para o mesmo `(agentId, event_id)` → ignora; se `atualizado_em <= deal.agent_updated_at` → ignora (não regride); `status_funil` sem mapa → `error: "status sem etapa mapeada: X"`; aplica etapa (timeline `etapa`, autor `agent:<id>`, texto "Ana moveu para {etapa}"), `fields` via `fieldMap`, `handoff` (`{ ativo, tipo, motivo, destino, desde }`; timeline `handoff` no instante em que `em_handoff` passa a `true`), `pre_reserva` em `fields.pre_reserva` + selo; recalcula `conversations.ai_handling = card no pipeline do agente && !handoff.ativo && etapa.kind === "open"` e publica `conversation.updated` e `deal.moved`.

- [ ] **Step 1:** Testes: evento novo cria contato e card em `qualificado`; mesmo `event_id` duas vezes → uma só mudança; evento com `atualizado_em` anterior → ignorado; `em_handoff: true` → `handoff.ativo`, timeline `handoff`, `ai_handling false`; evento seguinte sem handoff → selo sai; status desconhecido → `error` gravado e card intacto; movimento manual seguido de evento mais novo → prevalece o evento.
- [ ] **Step 2:** FAIL → implementar → PASS. Commit: `feat: worker aplica eventos da Ana no funil`.

### Task 26: Cópia do workflow da Ana e carga inicial

**Files:**
- Create: `docs/integracao-n8n.md` (passo a passo do nó HTTP), `scripts/import-ana-leads.ts` (lê um JSON/CSV exportado de `estado_lead` e posta cada linha em `/api/v1/agent/leads` com `atualizado_em` original, respeitando ordem cronológica)

- [ ] **Step 1 (manual, com o Matheus e acesso ao n8n):** duplicar o workflow `40qdXGZaPwFinIZx` como "Ana — cópia Nexo (teste)"; na cópia, apontar a instância para `nexo-dev` e adicionar, logo após o nó que grava `estado_lead`, um **HTTP Request**: `POST https://<túnel>/api/v1/agent/leads`, header `Authorization: Bearer <chave do agente da org de teste>`, body JSON com os campos do `AgentLeadEventSchema` (`event_id` = `{{$execution.id}}-{{$json.telefone}}`), timeout 5000 ms, "Continue on fail" ligado. Nenhum outro nó muda.
- [ ] **Step 2:** Mandar uma mensagem do celular do Matheus para `nexo-dev`; confirmar o card criado e movido no funil de teste em ≤ 10 s. Registrar o resultado em `docs/DIARIO.md`.
- [ ] **Step 3:** Testar `scripts/import-ana-leads.ts` com um arquivo de 3 linhas fictícias contra a org de teste: contatos entram com `created_at` = `atualizado_em` original (não contam como novos no período). Commit: `feat: script de carga inicial e guia da integração n8n`.

## Fatia 5 — Agenda e Google Calendar (D6, 08/12)

### Task 27: Unidades, agendamentos e calendário

**Files:**
- Create: `packages/db/src/schema/locations.ts`, `appointments.ts`, `apps/api/src/routes/org/locations.ts`, `apps/api/src/routes/org/appointments.ts`, `apps/web/src/routes/_app/agenda.tsx`, `apps/web/src/routes/_app/configuracoes/agenda.tsx`, `src/components/agenda/calendar.tsx`, `appointment-dialog.tsx`, testes
- Deps: `date-fns`, `date-fns-tz`; calendário próprio em CSS grid (sem biblioteca pesada)

**Interfaces:**
- Produces: `CRUD /api/org/locations { name, address, openingHours: { [weekday 0-6]: [{ start: "09:00", end: "18:00" }] } }` (admin); `GET /api/org/appointments?from&to&professionalId&locationId`; `POST /api/org/appointments { contactId, dealId?, professionalId, locationId, startsAt, durationMin, subject, notes, status }` → estados `pre_reservado | confirmado | realizado | nao_compareceu | cancelado`; devolve `warning: "fora_do_horario"` quando fora do funcionamento e o cliente só confirma com `{ confirmOutsideHours: true }`; `PATCH /api/org/appointments/:id`; timeline `agendamento`; `deals.next_appointment_at` atualizado; `publish(appointment.updated)`.

- [ ] **Step 1:** Testes: criar fora do horário sem confirmação → 409 `outside_hours`; com confirmação → 201; agendamento aparece na timeline do contato e em `next_appointment_at`; usuário de outra org → 404.
- [ ] **Step 2:** FAIL → implementar API, calendário dia/semana/mês com filtros, diálogo de criação acessível pela conversa, pelo card e pelo calendário (pré-preenchido com contato e `fields.pre_reserva`). PASS. Commit: `feat: agenda própria com unidades e horários`.

### Task 28: Conectar conta Google (OAuth próprio)

**Files:**
- Create: `packages/db/src/schema/google-calendar-links.ts`, `apps/api/src/google/oauth.ts`, `apps/api/src/routes/org/google.ts`, `apps/web/src/routes/_app/configuracoes/minha-conta.tsx`, testes
- Deps: `googleapis`
- Modify: `.env.example` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`)

**Interfaces:**
- Produces: fluxo OAuth **próprio** (decisão: controle total dos tokens e dos escopos; Better Auth continua só para login): `GET /api/org/google/connect` → URL com `access_type=offline`, `prompt=consent`, escopos `https://www.googleapis.com/auth/calendar.events` e `.../calendar.calendarlist.readonly`, `state` assinado; `GET /api/org/google/callback` grava `google_calendar_links { userId, email, accessToken, refreshToken (cifrados), calendarId: "primary" }`; `GET /api/org/google/calendars`; `PATCH /api/org/google { calendarId }`; `DELETE /api/org/google` (revoga token, apaga link e `google_events_cache`). `getGoogleClient(db, userId)` renova o access token quando expirado.

- [ ] **Step 1:** Testes com `googleapis` mockado: callback com `state` inválido → 400; callback válido grava tokens cifrados (coluna não contém o texto do token); desconectar apaga cache.
- [ ] **Step 2:** FAIL → implementar → PASS. Tela "Minha conta" com botão "Conectar Google Calendar", aviso prévio sobre a tela "app não verificado" e o passo "Avançado → Acessar". Commit: `feat: conectar conta Google`.
- [ ] **Step 3 (manual, com o Matheus, ~20 min):** roteiro clicável do Google Cloud (projeto, Calendar API, consentimento externo, publicar em produção, Search Console, cliente OAuth web com o redirect). Guardar `GOOGLE_CLIENT_ID/SECRET` só no `.env`.

### Task 29: Sync CRM → Google e leitura dos eventos do Google

**Files:**
- Create: `apps/worker/src/google/sync-appointment.ts`, `apps/worker/src/google/poll-events.ts`, `packages/db/src/schema/google-events-cache.ts`, testes
- Modify: `apps/api/src/routes/org/appointments.ts` (enfileira `googleSync` em criar/alterar/cancelar), `apps/web/src/components/agenda/calendar.tsx` (blocos "Google" hachurados, somente leitura; estado do sync no agendamento)

**Interfaces:**
- Produces: job `googleSync(appointmentId)`: cria/atualiza/apaga `events` no calendário alvo do profissional (`google_event_id`), `sync: "ok" | "pendente" | "erro"` + `sync_error`; retentativa BullMQ 5× com backoff exponencial; profissional sem Google → `sync: null` (nada a fazer). Job repetível `googlePoll` a cada 5 min por link: `events.list` com `syncToken` (ou janela −7/+60 dias no primeiro ciclo), ignora eventos cujo `id` está em `appointments.google_event_id`, grava os demais em `google_events_cache`; `410 Gone` → reinicia sem token. `GET /api/org/appointments` passa a incluir `googleBlocks: [{ start, end, title, professionalId }]`.

- [ ] **Step 1:** Testes com Google mockado: criar agendamento → `events.insert` com início/fim no fuso da organização e `sync: "ok"`; erro 500 → `sync: "erro"` e job reagendado; poll com 2 eventos (um deles criado pelo CRM) → 1 linha no cache; 410 → segunda chamada sem `syncToken`.
- [ ] **Step 2:** FAIL → implementar → PASS. Commit: `feat: sincronização com o Google Calendar`.

## Fatia 6 — Painel, relatórios e produção (D7, 09/12)

### Task 30: Agregações do painel

**Files:**
- Create: `packages/db/drizzle/0012_dashboard_views.sql`, `apps/api/src/routes/org/dashboard.ts`, `apps/api/src/dashboard/queries.ts`, `apps/api/test/dashboard.test.ts`

**Interfaces:**
- Produces: `GET /api/org/dashboard?from&to&pipelineId?&locationId?` → `{ period, previous, cards: { newContacts, openConversations, awaitingHuman, firstResponseMedianSec, humanAfterHandoffMedianSec, appointments, attendanceRate, wonValue }, funnel: [{ stageKey, name, entered, now, conversionFromPrevious }], leadsPerDay: [{ date, count }], messagesByAuthorWeekly: [{ week, agent, humans }], appointmentsByStatus: [...], upcomingAppointments: [...], awaitingHumanList: [...] }` com `delta` por cartão em relação ao período anterior de mesma duração. Definições (fixas): **aguardando humano** = conversa aberta cuja última mensagem é do contato há > 15 min e (`handoff.ativo` ou sem card no pipeline do agente ou já houve mensagem `user:*`); **1ª resposta** = primeira mensagem de saída após a primeira de entrada da conversa, qualquer autor; **resposta humana após handoff** = primeira `user:*` após `timeline handoff`; **comparecimento** = realizados ÷ (realizados + não compareceu); **vendas fechadas** = soma de `deals.value` que entraram em etapa `won` no período; tudo em SQL (CTEs/views), nada agregado no navegador.

- [ ] **Step 1:** Testes com dados semeados: cenário com 3 conversas (uma em handoff há 20 min sem resposta, uma respondida pela Ana, uma fora do funil respondida por humano) → `awaitingHuman === 1`; medianas calculadas; `conversionFromPrevious` do segundo estágio = `entered2 / entered1`; `delta` negativo quando o período anterior tem mais contatos; tempo de resposta `< 2000 ms` com 10 000 mensagens semeadas (teste marcado `slow`).
- [ ] **Step 2:** FAIL → implementar → PASS. Commit: `feat: agregações do painel no banco`.

### Task 31: Painel (página inicial) e Relatórios

**Files:**
- Create: `apps/web/src/routes/_app/index.tsx` (Painel), `relatorios.tsx`, `src/components/painel/kpi-tile.tsx`, `hbar-chart.tsx`, `line-chart.tsx` (SVG próprio, sem biblioteca), `grouped-bars.tsx`, `period-filter.tsx`, `apps/web/e2e/painel.spec.ts`

**Interfaces:**
- Consumes: `GET /api/org/dashboard`.
- Produces: layout do canvas (cartões com seta de variação; funil; linha; IA × equipe com legenda e cores `#0F8F7C` Ana / `#C26A0E` equipe; agendamentos por estado; próximos; aguardando humano); filtro de período (hoje / 7 dias / 30 dias / personalizado) e seletores de funil e unidade na URL (`?from&to&pipelineId&locationId`); cada número é um link para a lista filtrada (`/contatos?from&to`, `/caixa?filter=aguardando`, `/agenda?from&to&status=`, `/funil?pipelineId&stageId`); widgets de v1.1 **não** aparecem (sem placeholders). Relatórios = mesmos dados em gráficos maiores + tabela do funil com entradas, saídas e tempo médio por etapa.

- [ ] **Step 1:** Playwright: após login, a URL é `/` e o título é "Painel"; trocar para "7 dias" altera `?from` e os números; clicar no cartão "Aguardando humano" abre a caixa filtrada.
- [ ] **Step 2:** FAIL → implementar → PASS (também a 360 px: cartões em 2 colunas, gráficos empilhados). Commit: `feat(web): painel geral e relatórios`.

### Task 32: Produção na VPS

**Files:**
- Create: `apps/api/Dockerfile`, `apps/worker/Dockerfile`, `apps/web/Dockerfile` (build estático → Caddy), `docker-compose.prod.yml` (caddy, web, api, worker, postgres, redis, `backup` com `pg_dump` diário para o R2 via `rclone`), `Caddyfile` (`crm.iaraautomacoes.com.br` → web; `/api/*`, `/ws`, `/webhooks/*` → api), `.github/workflows/deploy.yml` (build das imagens → GHCR → SSH `docker compose pull && up -d` → `pnpm --filter @nexo/db migrate`), `docs/operacao.md` (como ver logs, reprocessar, restaurar backup)

- [ ] **Step 1 (com o Matheus):** VPS Hetzner criada, DNS `crm.iaraautomacoes.com.br` apontando (nuvem cinza), `.env` de produção preenchido na VPS (nunca no repo), chave de deploy no GitHub. Conexão sempre via `ssh-servidor.ps1`.
- [ ] **Step 2:** `docker compose -f docker-compose.prod.yml up -d` na VPS; `curl https://crm.iaraautomacoes.com.br/api/health` → `{ ok: true }`; login do superadmin funciona; e2e de fumaça contra produção passa.
- [ ] **Step 3 (com ok do Matheus na hora):** na Evolution da VPS atual, configurar `WEBHOOK_GLOBAL_ENABLED=true`, `WEBHOOK_GLOBAL_URL=https://crm.iaraautomacoes.com.br/webhooks/evolution/<segredo>`, eventos listados na SPEC; `docker service update --force` (Swarm) ou recriar o container; confirmar que a Ana continua respondendo em `nexo-dev` e que os eventos chegam em `webhook_events`. Se o global não rodar em paralelo ao webhook da Ana → plano B da SPEC, sem mexer no webhook dela.
- [ ] **Step 4:** Criar a organização **Be essence** (Premium, `America/Sao_Paulo`, admin = e-mail do Lucas), vincular a instância `be-essence`, `seedPipelineRa15`, criar o agente "Ana" e a chave. Commit: `chore: produção com Docker Compose, Caddy e deploy`.
- [ ] **Step 5 (com o Matheus, 09/12):** nó HTTP no workflow **de produção** da Ana apontando para `https://crm.iaraautomacoes.com.br/api/v1/agent/leads` com a chave da Be essence; `scripts/import-ana-leads.ts` com a exportação dos últimos 60 dias; conferir o funil.

## Fatia 7 — Go-live (D8, 10/12)

### Task 33: Checklist de go-live

- [ ] Equipe da Be essence convidada (admin + usuários); PWA instalado nos celulares; aviso sobre a tela do Google explicado ao Lucas; conta Google do Lucas conectada.
- [ ] Teste real: paciente de teste (número do Matheus) manda mensagem → aparece na caixa em ≤ 3 s; Ana responde → chip "Ana"; handoff → selo e compositor liberado; resposta pela caixa chega no celular; card segue o funil; agendamento criado vira evento no Google em ≤ 30 s.
- [ ] **Bloqueia o go-live:** R2 configurado, `dc run --rm backup now` com `backup ok` e esse backup restaurado num banco separado e conferido (`docs/operacao.md`, "Antes de pôr clientes no ar").
- [ ] Backup diário conferido (`pg_dump` no R2 do dia); tela de Saúde sem erros; `docs/DIARIO.md` atualizado com o que ficou para a v1.1.
- [ ] v1.1: retenção dos `webhook_events` já processados (guardam o corpo bruto, com mídia em base64 de até 64 MB); até lá, acompanhar o tamanho do banco.
- [ ] Se algo atrasar: a **primeira coisa a cortar** é a leitura dos eventos do Google (Task 29, poll), mantendo só CRM → Google.
