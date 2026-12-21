# Nexo CRM

**Antes de editar ou retomar:** confira repositório, PR e HEAD; leia [AGENTS](AGENTS.md), [Mission Lock](MISSION_LOCK.md), [Governance Lock](GOVERNANCE_LOCK.md), [Assets Lock](ASSETS_LOCK.md), [Provenance Lock](PROVENANCE_LOCK.md), [Índex](INDEX.md), [Handoff](HANDOFF.md) e [padrão industrial de PR](docs/governanca-operacional.md#padrão-industrial-de-pr-drift-lock-e-fiação). Se essa governança ainda estiver em PR, confirme a base com Matheus. Preserve o manifesto, a decisão humana e as provas do SHA. Não há autorização de produção implícita.

As diretrizes permanentes D01–D20 ficam em AGENTS.md, carregado aqui: @AGENTS.md

CRM multi-tenant da I.Ara com WhatsApp dentro do CRM, funis kanban, agenda com Google Calendar e agentes de IA ligados pela API. Primeiro cliente: Be essence (clínica de estética). Vendido em planos Essencial, Profissional e Premium.

## Comandos
```bash
pnpm install          # instalar (Node 24, pnpm 12)
docker compose up -d  # Postgres 16 e Redis 7 locais (abra o Docker Desktop antes)
pnpm dev              # web http://localhost:5173 · api http://localhost:3000 · worker
pnpm test             # testes unitários e de integração (Vitest)
pnpm e2e              # e2e de fumaça (Playwright)
pnpm lint             # Biome (lint + formato); pnpm lint:fix corrige
pnpm typecheck        # tipos em todos os pacotes
pnpm build            # build de produção
```

## Stack
- Monorepo pnpm + Turborepo, TypeScript strict, Biome, Vitest, Playwright
- `apps/web`: Vite + React 19 + TanStack Router/Query + Tailwind + shadcn/ui (PWA)
- `apps/api`: Fastify 5 + Zod + WebSocket; Better Auth (organization + admin)
- `apps/worker`: BullMQ + Redis 7
- `packages/db`: Postgres 16 + Drizzle + RLS · `packages/shared`: Zod, limites de plano, tipos
- Cloudflare R2 (mídia), Resend (e-mail), Docker Compose + Caddy na VPS Hetzner

## Estrutura
```
apps/web/        # SPA (rotas em src/routes, componentes em src/components; ui/ = shadcn)
apps/api/        # API Fastify (rotas em src/routes, plugins em src/plugins)
apps/worker/     # filas: eventos da Evolution, eventos de agentes, mídia, Google
packages/db/     # schema Drizzle, migrations (drizzle/), withOrg
packages/shared/ # planos e limites, normalizePhone, eventos de tempo real
docs/            # SPEC.md (fonte da verdade), PLANO.md (tarefas), DIARIO.md
```

## Convenções
- Arquivos em kebab-case, componentes em PascalCase; imports relativos com extensão `.ts`/`.tsx`
- Acesso a dados só na API e no worker, sempre dentro de `withOrg` (RLS por `app.organization_id`)
- Toda rota resolve a organização pela sessão; nunca confia em `organizationId` vindo do cliente. Dado de outra organização → 404
- Validação com Zod em toda fronteira (form, API, webhook)
- Limites por plano em `packages/shared/src/plans.ts`, checados na API. Limite atingido → `403 { error: "plan_limit", limit, requiredPlan }` e a tela diz "Disponível no plano {Nome}"
- Integração externa mostra estado compreensível na tela, trata a falha e oferece como recuperar a quem tem permissão (D08)
- Copy em português do Brasil, com acentos. Fuso padrão `America/Sao_Paulo`
- Commits convencionais (`feat:`, `fix:`, `chore:`, `test:`)

## Regras (IMPORTANTE)
- Antes de dizer que terminou: lint, typecheck e testes passando, com a saída mostrada.
- Migrations são SÓ aditivas. Nunca DROP, TRUNCATE, DELETE ou UPDATE em dados existentes sem o Matheus pedir.
- Nunca ler nem editar `.env`. Variável nova → adicionar ao `.env.example`.
- Nunca colocar chave secreta em código que roda no navegador. Tokens de terceiros cifrados (AES-256-GCM, `APP_ENCRYPTION_KEY`); chaves de API guardadas como hash SHA-256.
- Dado pessoal ou credencial nunca vai para log, commit, PR, print ou conversa; o repositório é público. Exemplo e teste usam dado fictício (D10).
- **Nenhum preço** aparece no produto.
- Nada muda na Evolution de produção, no workflow da Ana (n8n) nem no Postgres da Ana sem ok do Matheus na hora. Em desenvolvimento, só a instância `nexo-dev`. Nunca enviar WhatsApp para número que não seja o do Matheus em testes.
- `git push`, PR e merge só quando o Matheus pedir. Merge é sempre do Matheus.
- Não refatorar o que não foi pedido. Seguir o padrão do código vizinho. Não instalar dependência nova sem dizer por quê; antes disso, e antes de propor API paga, verificar se o que já existe atende (D11).

## Armadilhas conhecidas
- pnpm 12 bloqueia scripts de instalação: libere pacote novo em `allowBuilds` no `pnpm-workspace.yaml`.
- No Windows, o `docker` só funciona com o Docker Desktop aberto.
