<!-- id: NEXO-GOV-001 -->
# Governance Lock

## Pedido = PR

1. Registre o pedido com ID único, objetivo, escopo, exclusões e critérios de aceite.
2. Confira a base, o [Mission Lock](MISSION_LOCK.md), os ativos e as PRs abertas.
3. Trabalhe em branch própria a partir da base confirmada. Vincule o pedido à PR.
4. Faça as alterações necessárias e registre os testes executados e as limitações.
5. Solicite revisão independente proporcional ao risco. Registre o responsável pela aprovação e o plano de reversão.
6. O responsável pelo projeto decide o merge em `main`. O deploy exige a autorização e os controles do ambiente de produção.
7. Registre o SHA implantado e a evidência de saúde quando houver implantação autorizada.

## Limites de autoridade

As regras de [CLAUDE.md](CLAUDE.md) sobre produção, segredos, migrações e aprovação do Matheus permanecem válidas. Agentes podem preparar mudanças dentro do pedido autorizado. Alterar produção, integrar a `main`, modificar integrações reais ou ampliar permissões exige decisão específica do responsável. Se houver conflito entre instruções, registre a divergência e peça decisão antes da ação afetada.

## Modelo para a descrição da PR

- Pedido e missão
- Base e SHA da entrega
- Escopo e exclusões
- Critérios de aceite e evidências
- Testes executados, resultado e testes pendentes
- Riscos e reversão
- Responsável pela aprovação

Uma PR aberta, uma verificação de código e uma implantação são estados distintos. Registre cada estado com sua evidência.
