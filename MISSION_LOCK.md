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

Atribua um ID `NEXO-REQ-<número>` único no registro de pedidos da PR ou do índice. Relacione este ID a `NEXO-MIS-001`, ao pedido original, ao escopo, às exclusões, aos critérios de aceite e à PR. Reutilize o ID ao corrigir o mesmo pedido. Registre mudanças de escopo com aprovação explícita.
