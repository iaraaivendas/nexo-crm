# Segurança urgente antes do go-live: plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:executing-plans (o Matheus pediu execução nativa, em seguida). Os passos usam checkbox (`- [ ]`).

**Objetivo:** fechar antes de 10/12 três brechas e o uso além do contratado:
- a queda por pedido sem login;
- o superadmin protegido só por senha;
- segredos e backup sem proteção.

**Arquitetura:** tudo dentro do que já existe.
- Hook `onRequest` no webhook e limites no Caddy.
- Plugin `twoFactor` do Better Auth, com a exigência feita nos guardas do Nexo: `requireSuperadmin`, `loadOrgContext` e `loadSession`.
- Trava `pg_advisory_xact_lock` por organização nos limites do plano.
- Limitador em janela fixa, já usado no envio de mensagens, reaproveitado na API de agentes.
- Compose com variáveis explícitas por serviço.
- `age` com chave pública no backup.

**Stack:** Fastify 5, Better Auth 1.7.29, Drizzle 0.45 e Postgres 16, React 19 com TanStack Router, Caddy 2.11, Alpine (`age`) e Vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-seguranca-urgente-design.md`. A base é `docs/AUDITORIA.md`, itens 1, 2, 9 e 10 e foco 3.

## Restrições globais

- **Migrations:** só aditivas, com a tabela `two_factor` e a coluna `user.two_factor_enabled`. Nunca DROP, TRUNCATE, DELETE nem UPDATE de dado existente.
- **Hook da Forja:** ele bloqueia essas palavras em comandos bash e em mensagens de commit. Código que as contém (por exemplo `db.delete(`) vai pelas ferramentas Edit e Write, nunca por heredoc.
- **Dependências novas,** cada uma com o motivo dito no commit:
  - `uqr@0.1.3` (web, MIT, sem dependências): desenha o QR do app autenticador;
  - `@better-auth/utils@0.5.1` (devDependency da api, a mesma versão que o better-auth usa): gera códigos TOTP nos testes;
  - `age` (apk na imagem do backup): cifra o dump.
- **Segredos:** nenhuma variável nova no código do navegador. Nunca ler nem editar `.env`; variável nova vai ao `.env.example`.
- **Texto:** copy em pt-BR, com acentos.
- **Testes:** com Docker Desktop aberto (`docker compose up -d`) e um processo Vitest de banco por vez.
- **Commits:** convencionais, terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Produção:** nada toca nela (VPS, Evolution, n8n, Postgres da Ana).

## Pontos de atenção na revisão

1. **Cadastro abandonado no meio:** o superadmin chama `two-factor/enable` duas vezes antes de confirmar o código. A segunda chamada precisa funcionar e trocar o segredo; o teste fica na Tarefa 7.
2. **Código do login fora do prazo:** o código digitado depois dos 10 minutos do cookie pendente deve fazer a tela voltar ao passo da senha com uma mensagem clara. Teste na Tarefa 9.
3. **Rajada da Ana no limite:**
   - o evento 121 do minuto recebe 429 com `Retry-After` e nada é gravado;
   - texto acima de 2.000 caracteres em `campos` é cortado, não recusado.
   Testes na Tarefa 6.
4. **Reativação e convite ao mesmo tempo:** os dois disputam a mesma vaga e o total não passa do plano. Teste na Tarefa 5.
5. **Variável opcional vazia no compose:** chega como `""` e precisa valer como ausente. `RESEND_API_KEY=""` em produção derruba a subida; `MAIL_FROM=""` usa o padrão. Teste na Tarefa 3.

---

### Tarefa 1: Webhook confere o segredo antes de ler o corpo

**Arquivos:**
- Modificar: `apps/api/src/routes/webhooks/evolution.ts:25-35`
- Teste: `apps/api/test/webhook-evolution.test.ts`

**Interfaces:**
- Consome: nada.
- Produz: nada.

- [ ] **Passo 1: teste que falha.** Escreva o teste em `describe("POST /webhooks/evolution/:secret")`:

```ts
it("segredo errado é recusado antes de ler o corpo (JSON quebrado → 404, não 400)", async () => {
  const res = await ctx.app.inject({
    method: "POST",
    url: "/webhooks/evolution/errado",
    headers: { "content-type": "application/json" },
    payload: "{ isto não é json",
  });
  expect(res.statusCode).toBe(404);
  expect(res.json()).toEqual({ error: "not_found" });
});
```

- [ ] **Passo 2: rodar.** Rode `pnpm --filter @nexo/api exec vitest run test/webhook-evolution.test.ts`. Esperado: FALHA, recebe 400 e espera 404.
- [ ] **Passo 3: implementar.** Leve a checagem do segredo para um `onRequest` da própria rota (opção da rota, ao lado de `bodyLimit`). O `onRequest` roda antes do parser e já tem `request.params`. Ele devolve `reply.code(404).send({ error: "not_found" })` quando o segredo falta ou não confere. Tire essa checagem do handler e ajuste o comentário do `bodyLimit`.
- [ ] **Passo 4: rodar de novo.** Mesmo comando. Esperado: PASSA, o arquivo inteiro.
- [ ] **Passo 5: commit.** Mensagem: `fix(webhook): segredo conferido antes de ler o corpo (pedido sem segredo não gasta memória)`.

### Tarefa 2: Caddy com limite de corpo e bloqueio de moldura

**Arquivos:**
- Modificar: `infra/caddy/Caddyfile`
- Teste: `apps/worker/test/caddyfile.test.ts`, novo, no mesmo esquema do `backup-script.test.ts`: mora no worker porque `infra/` não tem Vitest.

**Interfaces:** nenhuma.

- [ ] **Passo 1: teste que falha.** O teste lê `infra/caddy/Caddyfile` e confere:
  - o bloco de headers contém `X-Frame-Options "DENY"`, `Content-Security-Policy "frame-ancestors 'none'"` e `Permissions-Policy "camera=(), geolocation=(), payment=(), usb=()"`. Microfone não entra na lista, porque a caixa pode gravar áudio;
  - o `handle` que casa `/webhooks/*` tem `request_body` com `max_size 70MB`;
  - o `handle` de `/api/*` e `/ws` tem `request_body` com `max_size 20MB`.

  Para separar os blocos, use uma regex por `handle @webhooks {…}` e `handle @backend {…}`.
- [ ] **Passo 2: rodar.** Rode `pnpm --filter @nexo/worker exec vitest run test/caddyfile.test.ts`. Esperado: FALHA.
- [ ] **Passo 3: implementar.** Separe `/webhooks/*` num matcher `@webhooks` próprio. Cada handle ganha o seu `request_body { max_size … }` antes do `reverse_proxy api:3000`. Ponha os três headers novos no bloco `header` existente.
- [ ] **Passo 4: rodar de novo.** Mesmo comando. Esperado: PASSA.
- [ ] **Passo 5: validar a sintaxe no Caddy real.** Pelo PowerShell, para o Git Bash não converter o caminho, rode:

```powershell
docker run --rm -e NEXO_HOST=crm.exemplo.com -v "C:/dev/nexo/infra/caddy:/etc/caddy:ro" caddy:2.11-alpine caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
```

Esperado: `Valid configuration`.
- [ ] **Passo 6: commit.** Mensagem: `fix(infra): Caddy limita o corpo (70 MB no webhook, 20 MB no resto) e bloqueia moldura`.

### Tarefa 3: Log sem tokens e e-mail obrigatório em produção

**Arquivos:**
- Modificar: `apps/api/src/logger.ts` (`redactUrl`) e `apps/api/src/config.ts:47-49`
- Teste: `apps/api/test/logger.test.ts` e `apps/api/test/config.test.ts`, os dois novos e sem banco

**Interfaces:**
- Produz: `redactUrl(url: string | undefined): string | undefined`, mesma assinatura, regra mais larga.

- [ ] **Passo 1: testes que falham.**

```ts
// logger.test.ts
it.each([
  ["/webhooks/evolution/seg", "/webhooks/evolution/***"],
  ["/api/auth/reset-password/tok123?callbackURL=/x", "/api/auth/reset-password/***?***"],
  ["/api/invitations/2f1c0b4e-uuid", "/api/invitations/***"],
  ["/api/org/contacts?q=Maria", "/api/org/contacts?***"],
  ["/api/org/deals", "/api/org/deals"],
])("redactUrl(%s) → %s", (inp, out) => expect(redactUrl(inp)).toBe(out));

// config.test.ts: vi.stubEnv com NODE_ENV=production, DATABASE_URL, BETTER_AUTH_URL,
// BETTER_AUTH_SECRET, APP_ENCRYPTION_KEY preenchidos; vi.unstubAllEnvs no afterEach
it("produção sem RESEND_API_KEY (ausente ou vazia) não sobe", () => {
  vi.stubEnv("RESEND_API_KEY", "");
  expect(() => loadConfig()).toThrow(/RESEND_API_KEY/);
});
it("produção com RESEND_API_KEY sobe; MAIL_FROM vazio usa o padrão", () => {
  vi.stubEnv("RESEND_API_KEY", "re_teste");
  vi.stubEnv("MAIL_FROM", "");
  const c = loadConfig();
  expect(c.resendApiKey).toBe("re_teste");
  expect(c.mailFrom).toBe("Nexo CRM <nao-responda@iaraautomacoes.com.br>");
});
it("desenvolvimento sem RESEND_API_KEY continua subindo (e-mail no log)", () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("RESEND_API_KEY", "");
  expect(loadConfig().resendApiKey).toBeNull();
});
```

- [ ] **Passo 2: rodar.** Rode `pnpm --filter @nexo/api exec vitest run test/logger.test.ts test/config.test.ts`. Esperado: FALHA nos casos novos.
- [ ] **Passo 3: implementar.**
  - **`redactUrl`:** troca o segmento depois de `/webhooks/evolution/`, `/api/auth/reset-password/` e `/api/invitations/` por `***` e troca qualquer query string por `?***`.
  - **`loadConfig`:**
    - `resendApiKey` vem de `required("RESEND_API_KEY")` em produção e de `process.env.RESEND_API_KEY || null` fora dela;
    - `mailFrom` usa `||`, não `??`;
    - `superadminEmail` passa a valer `null` quando a variável vier vazia.
- [ ] **Passo 4: rodar de novo.** Mesmo comando. Esperado: PASSA. Depois, `pnpm --filter @nexo/api exec vitest run test/webhook-evolution.test.ts`, que usa `loggerOptions`, também PASSA.
- [ ] **Passo 5: commit.** Mensagem: `fix(api): tokens, ids de convite e query string fora do log; produção exige RESEND_API_KEY`.

### Tarefa 4: Papel desconhecido vale como usuário comum

**Arquivos:**
- Modificar: `apps/api/src/plugins/auth.ts:110`
- Teste: `apps/api/test/members.test.ts`

- [ ] **Passo 1: teste que falha.**

```ts
it("membro com papel desconhecido é tratado como usuario (403 em rota de admin)", async () => {
  const org = await seedOrganization(ctx.db);
  const { cookie, userId } = await memberSession(ctx, org.id, "estranho@exemplo.com", "admin");
  await ctx.db.update(schema.member).set({ role: "owner" }).where(eq(schema.member.userId, userId));
  const res = await ctx.app.inject({ method: "GET", url: "/api/org/invitations", headers: { cookie } });
  expect(res.statusCode).toBe(403);
});
```

- [ ] **Passo 2: rodar.** Rode `pnpm --filter @nexo/api exec vitest run test/members.test.ts`. Esperado: FALHA, recebe 200.
- [ ] **Passo 3: implementar.** Com associação, o papel é `"admin"` só se `membership.role === "admin"`; qualquer outro vira `"usuario"`. Sem associação, só o superadmin chega aqui e continua `"admin"`.
- [ ] **Passo 4: rodar de novo.** Mesmo comando. Esperado: PASSA.
- [ ] **Passo 5: commit.** Mensagem: `fix(auth): papel de membro desconhecido não vira admin`.

### Tarefa 5: Limites do plano sob trava por organização

**Arquivos:**
- Modificar:
  - `apps/api/src/lib/plan-guard.ts`;
  - `apps/api/src/routes/org/members.ts`: `countSeats`, o POST de convites e o PATCH de membro;
  - `apps/api/src/routes/org/pipelines.ts`: o POST e o PATCH que desarquiva, por volta das linhas 72 e 104.
- Teste: `apps/api/test/members.test.ts` e `apps/api/test/pipelines.test.ts`

**Interfaces:**
- Produz: `lockPlanLimit(tx: Db | Tx, organizationId: string, key: LimitKey): Promise<void>`, que só vale dentro de transação. Ela executa:

```sql
select pg_advisory_xact_lock(hashtextextended('plan-limit:<key>:<organizationId>', 0))
```

- Produz: `countSeats(db: Db | Tx, organizationId: string)`, com a assinatura alargada.

- [ ] **Passo 1: testes que falham.**

```ts
// members.test.ts (Essencial: users = 2; o admin ocupa 1)
it("convites simultâneos não passam do limite de pessoas do plano", async () => {
  const org = await seedOrganization(ctx.db, { plan: "essencial" });
  const { cookie } = await memberSession(ctx, org.id, "dona@exemplo.com", "admin");
  const res = await Promise.all(
    [1, 2, 3, 4, 5].map((i) =>
      ctx.app.inject({ method: "POST", url: "/api/org/invitations", headers: { cookie },
        payload: { email: `p${i}@exemplo.com`, role: "usuario" } }),
    ),
  );
  expect(res.filter((r) => r.statusCode === 201)).toHaveLength(1);
  expect(res.filter((r) => r.statusCode === 403).every((r) => r.json().error === "plan_limit")).toBe(true);
});
it("reativar membro e convidar ao mesmo tempo não passam do limite", async () => {
  // Essencial; admin + membro inativo; PATCH active:true e POST convite em paralelo:
  // exatamente um dos dois dá 2xx e o outro dá 403 plan_limit
});

// pipelines.test.ts (Essencial: pipelines = 2)
it("funis criados ao mesmo tempo não passam do limite do plano", async () => {
  // 5 POST /api/org/pipelines em paralelo: o total de funis ativos termina em 2
  // e as recusas são 403 plan_limit
});
```

- [ ] **Passo 2: rodar.** Rode `pnpm --filter @nexo/api exec vitest run test/members.test.ts`, depois o mesmo com `test/pipelines.test.ts`, nunca os dois juntos. Esperado: FALHA, mais de um 201. Se a corrida não se reproduzir, registre uma `Ruling:` no ledger e aumente para 8 pedidos antes de implementar.
- [ ] **Passo 3: implementar.**
  - **Convite:** do `existingMember` até o `insert` tudo roda em `db.transaction`, abrindo com `lockPlanLimit(tx, org.id, "users")`. `sendMail` e `audit` ficam depois do commit.
  - **Reativação (PATCH):** `countSeats` e o `update` rodam numa transação com a mesma trava `"users"`.
  - **Funis:** `lockPlanLimit(tx, request.org.id, "pipelines")` antes de cada `activeCount` (criar e desarquivar), dentro do `orgTx`.
- [ ] **Passo 4: rodar de novo.** Os dois arquivos, um de cada vez. Esperado: PASSA.
- [ ] **Passo 5: commit.** Mensagem: `fix(planos): convite, reativação e funil sob trava por organização (limite não estoura em pedidos simultâneos)`.

### Tarefa 6: API de agentes com limite por agente, campos simples e evento validado

**Arquivos:**
- Modificar:
  - `apps/api/src/plugins/rate-limit.ts`;
  - `apps/api/src/routes/v1/agent-leads.ts`;
  - `packages/shared/src/agent-api.ts:45`;
  - o tipo de `campos` no worker (`apps/worker/src/agent/apply-lead-event.ts`), se o typecheck pedir.
- Teste: `apps/api/test/agent-leads.test.ts` e `packages/shared/src/agent-api.test.ts` (criar, se não existir)

**Interfaces:**
- Produz: `createFixedWindow(opts: { max: number; windowMs: number }): (key: string) => { limited: boolean; retryAfter: number }`. O `perUserRateLimit` passa a usá-lo, sem mudar o comportamento.
- Produz: `export const AGENT_EVENTS_PER_MINUTE = 120` em `agent-leads.ts`. O limitador é criado dentro do plugin, um por app, e a chave é `auth.agentId`.
- Produz: `campos` com tipo `Record<string, string | number | boolean | null>`.

- [ ] **Passo 1: testes que falham.**

```ts
// agent-api.test.ts
it("campos: objeto e lista viram texto JSON; texto longo é cortado em 2.000", () => {
  const ev = AgentLeadEventSchema.parse({ ...base, campos: {
    a: { x: 1 }, b: [1, 2], c: "ok", d: 3, e: true, f: null, g: "x".repeat(2500) } });
  expect(ev.campos).toEqual({ a: '{"x":1}', b: "[1,2]", c: "ok", d: 3, e: true, f: null, g: "x".repeat(2000) });
});

// agent-leads.test.ts
it("121º evento no mesmo minuto → 429 com Retry-After e nada gravado", async () => {
  // 120 eventos válidos (event_id distintos) → todos 202; o 121º → 429,
  // header retry-after numérico > 0, body { error: "rate_limited" };
  // webhook_events tem exatamente 120 linhas lead.upsert
});
it("grava o evento validado, sem campos desconhecidos do corpo", async () => {
  // POST com { ...válido, lixo: "x".repeat(1000) } → 202; payload gravado não tem "lixo"
});
it("GET /api/docs continua respondendo 200 com o schema", async () => { /* se já não existir */ });
```

- [ ] **Passo 2: rodar.** Rode `pnpm --filter @nexo/shared exec vitest run src/agent-api.test.ts` e depois `pnpm --filter @nexo/api exec vitest run test/agent-leads.test.ts`. Esperado: FALHA nos casos novos.
- [ ] **Passo 3: implementar.**
  - **`campos`:** o valor passa por `z.preprocess`. Objeto ou lista vira `JSON.stringify`; o resultado é uma união de texto cortado em 2.000 caracteres, número, booleano ou null.
  - **`/api/docs`:** usa `z.toJSONSchema(AgentLeadEventSchema, { io: "input" })`, porque transform não vira JSON Schema de saída.
  - **Na rota:**
    - logo depois de autenticar, aplica o limitador. Se estourar, responde 429 com `retry-after` e não grava nada;
    - o `payload` do `lead.upsert` passa a ser `parsed.data`;
    - o evento recusado continua gravando o corpo recebido. A Saúde mostra esse corpo, e o limitador já segura a quantidade.
- [ ] **Passo 4: rodar de novo.** Os mesmos comandos, mais `pnpm --filter @nexo/worker exec vitest run test/` para a parte de eventos de agente (`apply-lead-event`). Esperado: PASSA.
- [ ] **Passo 5: commit.** Mensagem: `fix(api-agentes): limite de 120 eventos/min por agente, campos só com valores simples, grava o evento validado`.

### Tarefa 7: Segundo fator do superadmin na API

**Arquivos:**
- Modificar:
  - `packages/db/src/schema/auth.ts`: coluna `twoFactorEnabled` no `user` e tabela `twoFactor`;
  - migration gerada: `packages/db/drizzle/0018_two_factor.sql`;
  - `apps/api/src/auth.ts`: plugin;
  - `apps/api/src/plugins/auth.ts`: `SessionUser`, `loadSession`, `PUBLIC_AUTH_ROUTES` e `loadOrgContext`;
  - `apps/api/src/plugins/superadmin.ts`;
  - `apps/api/test/helpers.ts`: `superadminSession`;
  - `apps/api/package.json`: devDependency.
- Teste: `apps/api/test/superadmin-2fa.test.ts`, novo

**Interfaces:**
- Produz: `SessionUser.twoFactorEnabled: boolean`. O `GET /api/me` devolve esse campo em `user`.
- Produz: rotas de superadmin sem segundo fator respondem `403 { error: "two_factor_required" }`.
- Produz: rotas do Better Auth abertas a mais:
  - `POST two-factor/enable` (`{ password }` → `{ totpURI, backupCodes[10] }`);
  - `POST two-factor/verify-totp` (`{ code }`);
  - `POST two-factor/verify-backup-code` (`{ code }`).
  `two-factor/disable` continua 404.
- Produz: `superadminSession(ctx)` devolve o cookie de um superadmin com `twoFactorEnabled = true`: liga a flag no banco depois do `signIn`. Assim os testes antigos de superadmin continuam valendo.

- [ ] **Passo 1: schema e migration (preparo, sem teste próprio).**
  - **Colunas:** siga o `schema.mjs` do plugin.
    - `two_factor`: `id` text pk, `secret` text not null, `backup_codes` text not null, `user_id` text not null com FK para `user.id` e `on delete cascade`, `verified` boolean default true, `failed_verification_count` integer default 0, `locked_until` timestamp.
    - Índices `twoFactor_secret_idx` e `twoFactor_userId_idx`.
    - `user.two_factor_enabled` boolean default false.
  - **Exportação:** exporte `twoFactor`.
  - **Gerar:** rode `pnpm --filter @nexo/db generate --name two_factor`. Esperado: o arquivo `0018_two_factor.sql` só com CREATE TABLE, ALTER TABLE … ADD COLUMN, CREATE INDEX e FK. Leia o arquivo.
- [ ] **Passo 2: dependência.** Rode `pnpm --filter @nexo/api add -D @better-auth/utils@0.5.1`, pelo motivo dito nas restrições.
- [ ] **Passo 3: testes que falham.** Escreva `superadmin-2fa.test.ts`. O código TOTP vem de `createOTP(segredo).totp()` de `@better-auth/utils/otp`. O segredo é o parâmetro `secret` do `totpURI`, decodificado de base32 com `@better-auth/utils/base32`. Se a decodificação não bater, confira em `node_modules/@better-auth/utils` como o `url()` codifica e registre uma `Ruling`. Casos:

```ts
it("superadmin sem segundo fator → 403 two_factor_required nas rotas de superadmin", ...);
it("superadmin sem segundo fator não entra em organização (sessão com org ativa → 403 no_organization)", ...);
it("cadastro: enable com senha devolve totpURI (issuer Nexo CRM) e 10 códigos; código errado → 401; certo → rotas de superadmin 200 e /api/me com twoFactorEnabled true", ...);
it("enable chamado duas vezes antes de confirmar: a segunda funciona e só o último segredo vale", ...);
it("login com segundo fator: sign-in devolve twoFactorRedirect e nenhuma sessão (/api/me 401); verify-totp com o cookie pendente cria a sessão", ...);
it("código reserva entra no lugar do código do app, uma vez só", ...);
it("enable sem a senha certa → 400 e nada muda", ...);
it("two-factor/disable não existe para o navegador (404)", ...);
```

- [ ] **Passo 4: rodar.** Rode `pnpm --filter @nexo/api exec vitest run test/superadmin-2fa.test.ts`. Esperado: FALHA, porque o plugin ainda não existe e as rotas dão 404.
- [ ] **Passo 5: implementar.**
  - **Plugin:** `twoFactor({ issuer: "Nexo CRM" })` em `createAuth`.
  - **Rotas abertas:** as três entram em `PUBLIC_AUTH_ROUTES`.
  - **Sessão:** `loadSession` lê `twoFactorEnabled` do usuário.
  - **Guarda de superadmin:** `requireSuperadmin`, depois do papel, exige a flag.
  - **Organização:** em `loadOrgContext`, sem associação, só passa superadmin com a flag.
  - **Testes antigos:** ajuste `superadminSession` como em Interfaces.
- [ ] **Passo 6: rodar de novo.** Rode `superadmin-2fa.test.ts`, `superadmin-orgs.test.ts`, `superadmin-health.test.ts` e `auth.test.ts`, um processo de cada vez. Esperado: PASSA. Depois, `pnpm --filter @nexo/db test`, para o RLS da estrutura continuar verde.
- [ ] **Passo 7: commit.** Mensagem: `feat(auth): segundo fator (app autenticador) obrigatório para o superadmin`. No corpo, diga o motivo da devDependency.

### Tarefa 8: Sessão do superadmin de 12 horas e auditoria das escritas dentro da clínica

**Arquivos:**
- Modificar:
  - `apps/api/src/plugins/auth.ts`: `loadSession`;
  - `apps/api/src/plugins/org-context.ts`: novo hook `auditSuperadminWrite`, registrado em `apps/api/src/app.ts`.
- Teste: `apps/api/test/superadmin-2fa.test.ts`

**Interfaces:**
- Produz: `export const SUPERADMIN_SESSION_MAX_MS = 12 * 60 * 60 * 1000`.
- Produz: entrada de auditoria `action: "superadmin_write"` com `organizationId` e `data: { method, route, status }`.

- [ ] **Passo 1: testes que falham.**

```ts
it("sessão de superadmin com mais de 12 h é revogada: 401 e a linha some", async () => {
  // superadminSession; created_at da sessão = agora − 13 h; GET /api/superadmin/organizations → 401;
  // a sessão não existe mais no banco
});
it("sessão de membro com 13 h continua valendo", ...);
it("escrita do superadmin dentro da organização entra na auditoria; leitura e escrita de admin comum não", async () => {
  // superadmin entra na org A; POST /api/org/pipelines → 201;
  // vi.waitFor: audit_log tem action "superadmin_write", organizationId A,
  //   data { method: "POST", route: "/api/org/pipelines", status: 201 };
  // GET /api/org/pipelines não grava nada; admin comum fazendo POST também não
});
```

- [ ] **Passo 2: rodar.** `superadmin-2fa.test.ts`. Esperado: FALHA.
- [ ] **Passo 3: implementar.**
  - **Sessão de 12 horas:** em `loadSession`, se o papel é superadmin e `Date.now() - createdAt > SUPERADMIN_SESSION_MAX_MS`, a linha da sessão é apagada pelo id (Drizzle, com a ferramenta Edit) e a função retorna sem preencher `request.user`.
  - **Auditoria:** o hook `onResponse` grava a entrada quando, ao mesmo tempo:
    - o usuário é superadmin;
    - `request.org` existe;
    - o método não é GET, HEAD nem OPTIONS;
    - o status é menor que 400.
  - **Falha no hook:** um erro ali vai só para o log, nunca derruba a resposta.
- [ ] **Passo 4: rodar de novo.** Mesmo arquivo, depois `test/isolation.test.ts`. Esperado: PASSA.
- [ ] **Passo 5: commit.** Mensagem: `feat(superadmin): sessão de 12 h e auditoria das escritas feitas dentro da organização`.

### Tarefa 9: Telas do segundo fator (login e cadastro do app)

**Arquivos:**
- Criar:
  - `apps/web/src/routes/ativar-verificacao.tsx`: rota fora do `_app`, com `AuthLayout`;
  - `apps/web/src/features/auth/two-factor.ts`: `secretFromTotpUri` e `qrDataUrl`.
- Modificar:
  - `apps/web/src/routes/login.tsx`;
  - `apps/web/src/routes/_app.tsx`;
  - `apps/web/src/features/auth/api.ts` e `types.ts`;
  - `apps/web/src/mocks/router.ts` e `src/mocks/seed.ts`;
  - `apps/web/e2e/helpers.ts`;
  - `apps/web/package.json` (`uqr@0.1.3`).
- Teste:
  - `apps/web/src/routes/two-factor.test.tsx`, no estilo do `router.test.tsx`, com `fetch` falso;
  - `apps/web/e2e/login.spec.ts`.

**Interfaces:**
- Consome: as rotas da Tarefa 7 e `Me.user.twoFactorEnabled`.
- Produz: `useSignIn()`, que devolve `{ twoFactorRedirect?: boolean }` e só recarrega o `me` quando não há segundo fator pendente.
- Produz: `useVerifyTwoFactor()` com `{ code: string; kind: "totp" | "backup" }`.
- Produz: `useEnableTwoFactor()`, que recebe `password` e devolve `{ totpURI, backupCodes }`.
- Produz: `secretFromTotpUri(uri: string): string`, que devolve o segredo em grupos de 4.
- Produz: `qrDataUrl(text: string): string`, que devolve `data:image/svg+xml` a partir de `renderSVG` do `uqr`. Antes de usar, confira a API no README do pacote.

**Copy fixa:**

| Situação | Texto |
|---|---|
| Passo do código no login, rótulo | **Código de verificação** |
| Passo do código no login, ajuda | "Abra o app autenticador do celular e digite o código de 6 dígitos do Nexo CRM." |
| Passo do código no login, botão | **Confirmar** |
| Passo do código no login, link | **Usar um código reserva** |
| Código errado | "Código incorreto. Confira o app e tente de novo." |
| Prazo esgotado | "O tempo para digitar o código acabou. Entre de novo." (volta ao passo da senha) |
| Excesso de tentativas | "Muitas tentativas. Espere um minuto e tente de novo." |
| Cadastro, título | "Ative a verificação em duas etapas" |
| Cadastro, subtítulo | "O acesso de superadmin abre todas as clínicas. Além da senha, o Nexo vai pedir um código do app autenticador do seu celular." |
| Cadastro, passo 1 | "Confirme sua senha" |
| Cadastro, passo 2 | QR; "Não consegue ler o QR? Digite esta chave no app:" seguida da chave; os 10 códigos; botão **Copiar códigos**; caixa obrigatória "Guardei os códigos reserva em lugar seguro"; campo do código; botão **Ativar** |

- [ ] **Passo 1: testes que falham.** No arquivo `two-factor.test.tsx`:

```ts
it("login com segundo fator: depois da senha pede o código; código certo entra no Painel", ...);
it("código errado mostra 'Código incorreto…' e continua no passo do código", ...);
it("prazo do código esgotado (401 INVALID_TWO_FACTOR_COOKIE) volta ao passo da senha com a mensagem", ...);
it("código reserva usa /two-factor/verify-backup-code", ...);
it("superadmin sem segundo fator é levado de /superadmin/organizacoes para /ativar-verificacao", ...);
it("cadastro: senha → QR, chave e 10 códigos; Ativar só habilita com a caixa marcada; código certo leva às organizações", ...);
it("secretFromTotpUri agrupa a chave de 4 em 4", ...);
```

  No e2e, em `login.spec.ts`: o superadmin entra com o código `123456`, e um código errado mostra o erro. No mock, o superadmin tem `twoFactorEnabled: true`. O `sign-in` desse usuário devolve `{ twoFactorRedirect: true }` sem sessão, e `verify-totp` aceita só `123456`. O `login()` do `e2e/helpers.ts` preenche o código quando o passo aparece.
- [ ] **Passo 2: rodar.** Rode `pnpm --filter @nexo/web exec vitest run src/routes/two-factor.test.tsx`. Esperado: FALHA.
- [ ] **Passo 3: implementar.**
  - **Dependência:** rode `pnpm --filter @nexo/web add uqr@0.1.3`. Não precisa liberar script de instalação.
  - **Telas e hooks:** conforme a copy e as interfaces acima, no estilo do `login.tsx`: `AuthLayout`, `form-stack`, `Input`, `Button` e a tremida no erro.
  - **Redirecionamento:** no `_app.tsx`, superadmin com `twoFactorEnabled === false` vai para `/ativar-verificacao`.
  - **Acesso à tela de cadastro:** a própria tela manda para `/` quem não é superadmin ou já ativou, e para `/login` quem não tem sessão.
- [ ] **Passo 4: rodar de novo.** O mesmo comando, depois `pnpm --filter @nexo/web test` e `pnpm --filter @nexo/web e2e`. Esperado: PASSA, com os e2e de superadmin entrando pelo código.
- [ ] **Passo 5: commit.** Mensagem: `feat(web): passo do código no login e tela para ativar o app autenticador do superadmin`. No corpo, diga o motivo do `uqr`.

### Tarefa 10: Backup cifrado com chave pública

**Arquivos:**
- Modificar: `infra/backup/backup.sh` e `Dockerfile:45` (`apk add --no-cache age rclone tzdata`)
- Teste: `apps/worker/test/backup-script.test.ts`

**Interfaces:**
- Produz: o script exige `BACKUP_AGE_RECIPIENT`.
- Produz: o arquivo no bucket se chama `nexo-AAAA-MM-DD-HHMM.sql.gz.age`.
- Produz: dentro do contêiner, os nomes `R2_*` continuam. A Tarefa 11 liga esses nomes às variáveis `BACKUP_R2_*` do `.env`.

- [ ] **Passo 1: testes que falham.** Os testes usam um `age` falso no `bin` do teste. Ele é escrito com a ferramenta Write, por causa das barras invertidas no template:

```sh
#!/bin/sh
# age falso: "-r <chave> -o <saída> <entrada>" grava "FAKE-AGE <chave>" e depois a entrada
[ -n "${FAKE_AGE_FAILS:-}" ] && { echo "age: falhou" >&2; exit 1; }
r=""; o=""
while [ $# -gt 1 ]; do case "$1" in -r) r="$2"; shift 2;; -o) o="$2"; shift 2;; *) break;; esac; done
{ printf 'FAKE-AGE %s\n' "$r"; cat "$1"; } > "$o"
```

  O `runBackup` passa `BACKUP_AGE_RECIPIENT: "age1chavepublica"` como padrão. Para ler o que foi enviado, tira a primeira linha e descompacta o resto.
  - **Sucesso:** o nome casa com `/nexo-\d{4}-\d{2}-\d{2}-\d{4}\.sql\.gz\.age/`; a primeira linha é `FAKE-AGE age1chavepublica`; o resto descompactado contém "PostgreSQL database dump complete"; `backup ok` aparece.
  - **Sem chave:** com `BACKUP_AGE_RECIPIENT=""`, o status é diferente de 0; o stderr menciona `BACKUP_AGE_RECIPIENT`; nada é enviado e nada é apagado.
  - **Falha na cifra:** com `FAKE_AGE_FAILS=1`, o status é diferente de 0; o stderr contém "a cifra não terminou"; nada é enviado e nada é apagado.
  - **Testes antigos:** os quatro continuam valendo com o nome `.sql.gz.age`.
- [ ] **Passo 2: rodar.** Rode `pnpm --filter @nexo/worker exec vitest run test/backup-script.test.ts`. Esperado: FALHA.
- [ ] **Passo 3: implementar.**
  - **Chave obrigatória:** `: "${BACKUP_AGE_RECIPIENT:?configure a chave pública do backup (docs/operacao.md)}"`.
  - **Cifra:** depois da checagem de integridade, `age -r "$BACKUP_AGE_RECIPIENT" -o "$tmp.age" "$tmp"`. Se falhar: "backup falhou: a cifra não terminou", apaga os temporários e retorna 1.
  - **Envio:** apaga o `$tmp` sem cifra logo depois de cifrar. Envia e confere o tamanho do `$tmp.age`.
  - **Nome:** `nome="nexo-…sql.gz.age"`.
- [ ] **Passo 4: rodar de novo.** Mesmo comando. Esperado: PASSA.
- [ ] **Passo 5: verificar a imagem real.** Pelo PowerShell:

```powershell
docker build --target backup -t nexo-backup-teste C:/dev/nexo
docker run --rm --entrypoint sh nexo-backup-teste -c 'age-keygen -o /tmp/k 2>/dev/null; echo ida-e-volta | age -r "$(age-keygen -y /tmp/k)" | age -d -i /tmp/k'
```

Esperado: `ida-e-volta`.
- [ ] **Passo 6: commit.** Mensagem: `feat(backup): dump cifrado com age (chave pública); sem a chave, o backup não envia nada`.

### Tarefa 11: Variáveis por serviço, papel só leitura do backup e documentação

**Arquivos:**
- Modificar: `docker-compose.prod.yml`, `.env.example` e `docs/operacao.md`
- Criar: `infra/postgres-prod/02-backup-role.sh`, com modo 100755 via `git update-index --chmod=+x`

**Interfaces:**
- Consome: os nomes da Tarefa 10.
- Produz: variáveis novas do `.env` de produção: `NEXO_BACKUP_DB_PASSWORD`, `BACKUP_R2_ACCESS_KEY_ID`, `BACKUP_R2_SECRET_ACCESS_KEY`, `BACKUP_R2_BUCKET` e `BACKUP_AGE_RECIPIENT`.

**O que cada serviço recebe** (tirar `env_file: .env` do `x-node` e do `backup`):

| Serviço | Variáveis |
|---|---|
| âncora `x-node-env` (comum a api e worker) | `NODE_ENV`, `DATABASE_URL`, `REDIS_URL`, `APP_ENCRYPTION_KEY: ${APP_ENCRYPTION_KEY:?}`, `BETTER_AUTH_URL: ${BETTER_AUTH_URL:?}`, `EVOLUTION_BASE_URL`, `EVOLUTION_GLOBAL_APIKEY`, os quatro `R2_*`, `STORAGE_LOCAL_DIR`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` (opcionais com `${X:-}`) |
| api | `<<: *node-env` mais `BETTER_AUTH_SECRET: ${…:?}`, `RESEND_API_KEY: ${…:?}`, `SUPERADMIN_EMAIL`, `MAIL_FROM`, `EVOLUTION_WEBHOOK_SECRET`, `EVOLUTION_PUBLIC_WEBHOOK_URL` |
| worker | `*node-env` |
| backup | `PGUSER: nexo_backup`, `PGPASSWORD: ${NEXO_BACKUP_DB_PASSWORD:?}`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID: ${BACKUP_R2_ACCESS_KEY_ID:?}`, `R2_SECRET_ACCESS_KEY: ${BACKUP_R2_SECRET_ACCESS_KEY:?}`, `R2_BUCKET: ${BACKUP_R2_BUCKET:?}`, `BACKUP_AGE_RECIPIENT: ${…:?}`, `BACKUP_HOUR`, `BACKUP_KEEP_DAYS` |
| postgres | também `NEXO_BACKUP_DB_PASSWORD: ${…:?}` |

O `02-backup-role.sh` segue o modelo do `01-app-role.sh`:

```sql
CREATE ROLE nexo_backup LOGIN PASSWORD :'pw' NOSUPERUSER BYPASSRLS;
GRANT pg_read_all_data TO nexo_backup;
```

- [ ] **Passo 1: o compose resolve e não vaza.** Crie um `.env` de mentira no scratchpad, com valores falsos para todas as variáveis obrigatórias. Rode `docker compose --env-file <arquivo> -f docker-compose.prod.yml config --format json > <saida>` e confira com `node -e`:
  - nenhum serviço tem `env_file`;
  - `POSTGRES_PASSWORD` só aparece no serviço `postgres`;
  - `BETTER_AUTH_SECRET` e `RESEND_API_KEY` só no `api`;
  - o `backup` tem `PGUSER=nexo_backup` e nenhuma variável `BETTER_AUTH_*`, `APP_ENCRYPTION_KEY` nem `EVOLUTION_*`.

  Esperado antes da mudança: FALHA (`env_file` presente). Depois: tudo confere.
- [ ] **Passo 2: implementar** o compose conforme a tabela e o `02-backup-role.sh`.
- [ ] **Passo 3: rodar** o passo 1 de novo. Esperado: confere.
- [ ] **Passo 4: verificar o papel de backup num Postgres descartável.** Pelo PowerShell, o contêiner se chama `nexo-pg-backup-teste`:
  1. Suba o contêiner com `postgres:16.16-alpine`, o volume `C:/dev/nexo/infra/postgres-prod:/docker-entrypoint-initdb.d:ro`, `POSTGRES_PASSWORD`, `NEXO_DB_PASSWORD` e `NEXO_BACKUP_DB_PASSWORD` de teste.
  2. Como `nexo`, crie a tabela `t (org text)` com RLS forçado e a policy `org = current_setting('app.organization_id', true)`, e insira duas linhas.
  3. Rode `pg_dump -U nexo_backup nexo` e confira que as duas linhas aparecem no dump.
  4. Tente um `insert` como `nexo_backup` e confira que recebe `permission denied`.
  5. Remova o contêiner.
- [ ] **Passo 5: documentação.**
  - **`.env.example`:** seção comentada "Só produção", com as cinco variáveis novas. Avisa que `RESEND_API_KEY` é obrigatória em produção.
  - **`docs/operacao.md`:**
    - modelo do `.env` com as variáveis novas;
    - bucket de backup separado, com token só desse bucket;
    - gerar a chave do backup: `age-keygen` no computador do Matheus (winget `FiloSottile.age`). Plano B: gerar dentro do contêiner de backup e copiar para fora;
    - restaurar: `age -d -i chave.txt arquivo.sql.gz.age | gunzip | psql …`;
    - banco já criado antes deste commit: rodar o SQL do `02-backup-role.sh` à mão;
    - segundo fator: ativar no primeiro login;
    - celular perdido: código reserva;
    - perdeu tudo: comando no servidor, que só o Matheus roda, para zerar o segundo fator do superadmin.
- [ ] **Passo 6: commit.** Mensagem: `fix(infra): cada serviço recebe só as próprias variáveis; backup lê com papel só leitura e bucket próprio`.

### Tarefa 12: Verificação final

- [ ] **Passo 1:** rode `pnpm lint`, `pnpm typecheck`, `pnpm test` e `pnpm --filter @nexo/web e2e`, com a saída redirecionada para arquivos no workspace. Leia o final de cada um. Esperado: tudo verde. Os 436 testes de antes passam, mais os novos.
- [ ] **Passo 2:** atualize `docs/AUDITORIA.md`, marcando como resolvidos os itens 1 e 2, a parte de segredos, log e backup do item 9 e a parte de moldura do item 10, cada um com o commit. Mensagem do commit: `docs: auditoria com a onda 1 de segurança resolvida`.
