<!-- id: NEXO-AST-001 -->
# Assets Lock

Inventário inicial dos ativos de referência. Os IDs identificam os ativos e permanecem estáveis quando o caminho muda. Consulte [INDEX.md](INDEX.md) para o mapa completo.

| ID | Caminho | Uso |
| --- | --- | --- |
| NEXO-AST-002 | [apps/web](apps/web) | Interface |
| NEXO-AST-003 | [apps/api](apps/api) | API e regras |
| NEXO-AST-004 | [apps/worker](apps/worker) | Filas e tarefas |
| NEXO-AST-005 | [packages/db](packages/db) | Dados e migrações |
| NEXO-AST-006 | [packages/shared](packages/shared) | Contratos e planos |
| NEXO-AST-007 | [packages/evolution](packages/evolution) | Cliente Evolution |
| NEXO-AST-008 | [packages/google](packages/google) | Cliente Google |
| NEXO-AST-009 | [packages/storage](packages/storage) | Armazenamento |
| NEXO-AST-010 | [Dockerfile](Dockerfile) | Imagens de serviços |
| NEXO-AST-011 | [docker-compose.prod.yml](docker-compose.prod.yml) | Composição de produção |
| NEXO-AST-012 | [pnpm-lock.yaml](pnpm-lock.yaml) | Versões resolvidas |
| NEXO-AST-013 | [scripts/check-governance.mjs](scripts/check-governance.mjs) | Verificação documental |
| NEXO-AST-014 | [scripts/check-request.mjs](scripts/check-request.mjs) | Verificação de pedido e diff |
| NEXO-AST-015 | [governance.yml](.github/workflows/governance.yml) | CI de governança |
| NEXO-AST-016 | [governance/requests](governance/requests) | Registro de pedidos |

Para novos ativos, registre ID livre, caminho, finalidade, origem e vínculo com o pedido. Preserve a relação com o caminho anterior em renomeações. Para uma entrega binária, registre hash SHA-256, tamanho e commit de origem na evidência da PR. O lock do pnpm mantém sua função própria.
