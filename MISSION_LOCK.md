<!-- id: NEXO-MIS-001 -->
# Mission Lock

## Missão

Entregar e evoluir o CRM multiempresa da I.Ara com mudanças rastreáveis, verificáveis e reversíveis. A referência funcional é [docs/SPEC.md](docs/SPEC.md). Decisões posteriores precisam de registro e aprovação do responsável.

## Escopo de referência

- CRM com organizações, acesso por papéis, contatos, conversas, funis, agenda e indicadores.
- Integrações previstas com WhatsApp, agentes externos e Google Calendar.
- Limites por plano aplicados na API. Cobrança e preços seguem as decisões específicas documentadas.
- Melhorias precisam de benefício identificável e critérios de aceite ligados ao pedido.

## Limites

Preservar dados, isolamento entre organizações, histórico e integrações existentes. Mudanças em produção, no fluxo da Ana, em serviços externos ou em permissões exigem autorização específica. A migração de provedor de WhatsApp depende de decisão própria e da revisão da PR correspondente.

## Registro por pedido

Atribua um ID `NEXO-REQ-<número>` único em um manifesto novo por PR, conforme o [Governance Lock](GOVERNANCE_LOCK.md). Relacione o ID à missão, à origem, ao escopo, às exclusões, aos critérios de aceite e à PR. Reutilize o ID ao corrigir a mesma PR. Uma nova PR recebe novo ID e referencia o pedido anterior quando houver continuidade. Registre mudanças de escopo com aprovação explícita.

Toda evolução deve ter benefício identificável, preservação do que já funciona e reversão proporcional ao risco. Evite refatoração, novas dependências e ganhos presumidos sem justificativa no pedido.
