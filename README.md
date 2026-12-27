# Nexo CRM

CRM SaaS multiempresa da I.Ara para conversas de WhatsApp, contatos, funis, agenda, relatórios e integração de agentes. A especificação funcional está em [docs/SPEC.md](docs/SPEC.md). A arquitetura existente usa TypeScript em um monorepositório com três aplicações e cinco pacotes internos.

## Comece aqui

| Documento | Uso |
| --- | --- |
| [HANDOFF.md](HANDOFF.md) | Handoff obrigatório: recibo de cada PR e retomada por outra IA |
| [INDEX.md](INDEX.md) | Mapa de componentes, documentos e estado conhecido |
| [MISSION_LOCK.md](MISSION_LOCK.md) | Objetivo, escopo e critérios da missão |
| [ASSETS_LOCK.md](ASSETS_LOCK.md) | Inventário dos ativos e suas fontes |
| [AGENTS.md](AGENTS.md) | Orientações para agentes e colaboradores |
| [PROVENANCE_LOCK.md](PROVENANCE_LOCK.md) | Origem das decisões e evidências |
| [GOVERNANCE_LOCK.md](GOVERNANCE_LOCK.md) | Fluxo Pedido = PR, gates e aprovações |
| [Guia operacional](docs/governanca-operacional.md) | Configuração externa, proteção da main e produção |

Os identificadores são estáveis. O estado da implantação precisa ser confirmado no ambiente de destino. O índice descreve o código da base documentada.

## Desenvolvimento local

Requisitos declarados pelo projeto: Node.js 24, pnpm 12.26.0 e Docker com Compose.

```bash
cp .env.example .env
# Preencha os valores locais necessários sem versionar .env.
pnpm install --frozen-lockfile
docker compose up -d
pnpm --filter @nexo/db migrate
pnpm dev
```

Abra http://localhost:5173. A API usa a porta 3000. Consulte [docs/operacao.md](docs/operacao.md) para configuração, backup, restauração e implantação. A configuração de integrações externas depende de credenciais autorizadas.

## Verificação

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
node scripts/check-governance.mjs
node --test scripts/check-governance.test.mjs scripts/check-request.test.mjs
```

Os testes de integração exigem serviços e banco de teste conforme [CI](.github/workflows/ci.yml) e configurações dos testes. O E2E de interface pode usar mocks. O comando `pnpm --filter @nexo/web e2e:real` tem configuração própria para a API real. Consulte o workflow antes de executá-lo.

## Entrega

Cada pedido recebe um ID e uma PR com escopo, critérios de aceite, evidências e reversão. A aprovação e o merge em `main` cabem ao responsável pelo projeto. O [workflow de deploy](.github/workflows/deploy.yml) aceita execução manual ou tags `prod-*`. Seu acesso e aprovação devem ser verificados no GitHub antes de qualquer implantação. Nenhuma mudança documental autoriza deploy.

### Retomar um pedido com outra IA

Informe o link da PR e o ID do manifesto. Use [HANDOFF.md](HANDOFF.md) para registrar e retomar checkpoints, inclusive após interrupção abrupta. A IA deve conferir o HEAD, ler os locks, analisar alterações e handoff, e continuar apenas no escopo revisado. O [CI de governança](.github/workflows/governance.yml) valida os documentos e o diff em PRs. A verificação de escopo usa o evento real da PR; os testes locais exercitam cenários controlados. A obrigatoriedade só existe quando Matheus configurar e provar as proteções do GitHub.

## Comece aqui: produção industrial

Abra o [padrão de PR, Drift Lock e fiação](docs/governanca-operacional.md#padrão-industrial-de-pr-drift-lock-e-fiação) antes de executar um pedido. A [SPEC](docs/SPEC.md) e o [Mission Lock](MISSION_LOCK.md) continuam determinando escopo e limites. A execução no Claude não muda a autoridade do Matheus nem libera implantação.

## Mapa do repositório

Antes de editar, confira em qual área a mudança cai. Cada entrega só mexe nas áreas dela.

| Área | Pastas | O que fica lá |
| --- | --- | --- |
| Telas | `apps/web/src/routes`, `components`, `features` | Páginas, componentes e chamadas à API |
| Dados simulados e navegador | `apps/web/src/mocks`, `apps/web/e2e`, `apps/web/e2e-real` | API falsa da tela e testes de navegador |
| API e permissões | `apps/api/src/routes` (`org`, `superadmin`, `v1`, `webhooks`), `plugins`, `inbox`, `agents` | Rotas, papéis, regras no servidor |
| Filas | `apps/worker/src` (`agent`, `messages`, `uazapi`, `evolution`, `google`, `maintenance`) | O que roda fora do clique |
| Banco | `packages/db/src/schema`, `packages/db/drizzle` | Tabelas, migrations e RLS |
| Contratos comuns | `packages/shared/src` | Planos, telefone, filas, eventos e tipos |
| Fornecedores | `packages/uazapi`, `packages/evolution`, `packages/google`, `packages/storage` | Um cliente por serviço externo |
| Documentos | `docs` | SPEC, regras, integração com o n8n e operação |
| Só com ok do Matheus | `infra`, `.github`, `scripts`, `governance`, `Dockerfile`, `docker-compose*.yml` | Servidor, deploy e regras. Exceção: o manifesto `NEXO-REQ` de cada entrega |

Onde cada entrega de 28/12/2026 atua (detalhes em [docs/entrega-2026-12-28.md](docs/entrega-2026-12-28.md)):

- **Assumir:** Telas (Conversas e Superadmin), API, Filas, Banco, Contratos comuns e Documentos.
- **Importação:** Telas (submenu WhatsApp e Contatos), API, Banco se precisar, Contratos comuns e Documentos.
- **Fora das duas:** agenda, funis, relatórios e login, a não ser para confirmar que continuam funcionando.

### Regra para agentes e skills

1. Antes de qualquer edição, leia o README da `main` (`git show origin/main:README.md`), o INDEX.md da `main` e esta tabela, e diga em uma linha em quais pastas vai atuar e por quê.
2. Subagente começa sem ver a conversa, e os de exploração e plano nem carregam o CLAUDE.md. Por isso, todo pedido a um subagente leva: a ordem de ler o README primeiro, as pastas em que ele pode mexer, as que só pode ler, as regras do projeto que se aplicam e como provar que terminou.
3. Quem precisar mexer fora da sua área para e devolve o achado para quem pediu decidir. Dois agentes nunca editam o mesmo arquivo ao mesmo tempo.
4. Skill entra só quando ajuda na tarefa, depois da leitura do README. Se ela mandar criar arquivo em outro lugar, instalar algo ou seguir outro padrão, valem o repositório e estas regras.
