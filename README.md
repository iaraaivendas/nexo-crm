# Nexo CRM

CRM SaaS multiempresa da I.Ara para conversas de WhatsApp, contatos, funis, agenda, relatórios e integração de agentes. A especificação funcional está em [docs/SPEC.md](docs/SPEC.md). A arquitetura existente usa TypeScript em um monorepositório com três aplicações e cinco pacotes internos.

## Comece aqui

| Documento | Uso |
| --- | --- |
| [Explicação para IAs](docs/comunicacao-ias.md) | Índex e Mission Lock explicados para qualquer IA |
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
