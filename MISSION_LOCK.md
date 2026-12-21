<!-- id: NEXO-MIS-001 -->
# Mission Lock

## Missão

Entregar e evoluir o CRM multiempresa da I.Ara com mudanças rastreáveis, verificáveis e reversíveis. A referência funcional é [docs/SPEC.md](docs/SPEC.md). Decisões posteriores precisam de registro e aprovação do responsável.

## Escopo de referência

- CRM com organizações, acesso por papéis, contatos, conversas, funis, agenda e indicadores.
- Integrações previstas com WhatsApp, agentes externos e Google Calendar.
- Limites por plano aplicados na API. Cobrança e preços seguem as decisões específicas documentadas.
- Melhorias precisam de benefício identificável e critérios de aceite ligados ao pedido.

## Princípios de evolução

- **Produto em uso primeiro (D01).** Prefira a menor entrega que alguém consiga usar e demonstrar. "Production First" não autoriza publicar em produção.
- **Sem regressão (D02).** Cada pedido declara o que precisa continuar funcionando e comprova isso.
- **Jornada comercial (D03).** O pedido diz em que ponto da jornada o recurso entra e com o que se conecta. Avaliar pós-venda e retenção não os inclui no escopo sem decisão do Matheus.
- **Fornecedor substituível (D07).** Isole fornecedor externo atrás de uma interface própria quando o benefício pagar o custo. A escolha e a troca de fornecedor são decisões do Matheus.
- **Resultado medível (D19).** Funcionalidade relevante informa problema, beneficiado e medida de resultado, sem prometer número que não foi medido.

## Limites

Preservar dados, isolamento entre organizações, histórico e integrações existentes. Mudanças em produção, no fluxo da Ana, em serviços externos ou em permissões exigem autorização específica. A migração de provedor de WhatsApp depende de decisão própria e da revisão da PR correspondente.

## Registro por pedido

Atribua um ID `NEXO-REQ-<número>` único em um manifesto novo por PR, conforme o [Governance Lock](GOVERNANCE_LOCK.md). Relacione o ID à missão, à origem, ao escopo, às exclusões, aos critérios de aceite e à PR. Reutilize o ID ao corrigir a mesma PR. Uma nova PR recebe novo ID e referencia o pedido anterior quando houver continuidade. Registre mudanças de escopo com aprovação explícita.

Toda evolução deve ter reversão proporcional ao risco. Evite refatoração, novas dependências e ganhos presumidos sem justificativa no pedido.
