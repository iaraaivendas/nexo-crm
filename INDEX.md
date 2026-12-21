<!-- id: NEXO-IDX-001 -->
# Índice do Nexo CRM

## Componentes presentes na base

| Componente | Local | Estado conhecido |
| --- | --- | --- |
| Web | [apps/web](apps/web) | Código da interface presente |
| API | [apps/api](apps/api) | Código dos endpoints presente |
| Worker | [apps/worker](apps/worker) | Código das filas presente |
| Banco | [packages/db](packages/db) | Schema e migrações presentes |
| Contratos | [packages/shared](packages/shared) | Tipos, validação e planos presentes |
| WhatsApp | [packages/evolution](packages/evolution) | Cliente Evolution presente na base |
| Google | [packages/google](packages/google) | Cliente Calendar presente |
| Arquivos | [packages/storage](packages/storage) | Drivers local e R2 presentes |

## Documentos

- [README.md](README.md) — entrada e comandos.
- [Explicação para IAs](docs/comunicacao-ias.md) — como ler este Índex e o Mission Lock; [llms.txt](llms.txt) é a porta de entrada por link.
- [HANDOFF.md](HANDOFF.md) — protocolo permanente de continuidade; cada PR guarda o estado atual.
- [MISSION_LOCK.md](MISSION_LOCK.md) — missão.
- [ASSETS_LOCK.md](ASSETS_LOCK.md) — inventário.
- [AGENTS.md](AGENTS.md) — instruções.
- [PROVENANCE_LOCK.md](PROVENANCE_LOCK.md) — origem e evidências.
- [GOVERNANCE_LOCK.md](GOVERNANCE_LOCK.md) — aprovações e PR.
- [Guia operacional](docs/governanca-operacional.md) — proteções externas e protocolo de revisão.
- [Registro inicial de pedido](governance/requests/NEXO-REQ-001.json) — PR #2; governança executável em revisão.
- [SPEC](docs/SPEC.md) — requisitos funcionais.
- [PLANO](docs/PLANO.md) — plano histórico de implementação.
- [Decisões](docs/decisoes-v1.md) e [auditoria](docs/AUDITORIA.md) — histórico e achados.
- [Operação](docs/operacao.md) — implantação, backup e restauração.
- [Integração n8n](docs/integracao-n8n.md) — ligação da Ana.
- [Redesenho](docs/redesign/mega-prompt-interface.md) — proposta visual.

## Execução e entregas

| Item | Fonte | Estado |
| --- | --- | --- |
| CI | [ci.yml](.github/workflows/ci.yml) | Configurado no repositório |
| Governança | [governance.yml](.github/workflows/governance.yml) | Em revisão na PR #2, com [execução remota comprovada](https://github.com/iaraaivendas/nexo-crm/actions/runs/50868615308); obrigatoriedade não ligada em 21/12/2026 |
| Deploy | [deploy.yml](.github/workflows/deploy.yml) | Configurado para execução manual ou tag |
| Serviços | [Compose de produção](docker-compose.prod.yml) | Configuração presente |
| Versão em produção | `/opt/nexo/deployed.env` | Não verificada nesta revisão |

Registre aqui a PR, o SHA e a evidência de novas entregas após aprovação. Confirme a versão efetivamente implantada no ambiente autorizado antes de marcar como em execução. A [PR #1](https://github.com/iaraaivendas/nexo-crm/pull/1) deve ser acompanhada separadamente até sua integração.

## Índex técnico: PR, jornada e fiação

Leia o [padrão industrial de PR](docs/governanca-operacional.md#padrão-industrial-de-pr-drift-lock-e-fiação). Use a SPEC para produto e rotas, e prove `Web → API → organização/ID → banco → Worker/conector → retorno/erro` até o limite da fatia. Integração em PR própria não comprova mudança de provedor em produção.
