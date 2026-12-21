<!-- id: NEXO-INS-001 -->
# Orientações para agentes

Leia [GOVERNANCE_LOCK.md](GOVERNANCE_LOCK.md), [MISSION_LOCK.md](MISSION_LOCK.md), [ASSETS_LOCK.md](ASSETS_LOCK.md), [PROVENANCE_LOCK.md](PROVENANCE_LOCK.md) e [INDEX.md](INDEX.md). Consulte [CLAUDE.md](CLAUDE.md) e a especificação antes de modificar código.

- Confirme branch, SHA, pedido e PRs abertas. Preserve alterações de outros colaboradores.
- Vincule cada mudança ao pedido. Se houver divergência de escopo, registre a dúvida e suspenda apenas a ação afetada.
- Siga os padrões locais. Preserve o isolamento por organização, os papéis, os limites por plano e o histórico.
- Não leia nem versione `.env`. Use `.env.example` para documentar variáveis sem segredos.
- Migrações são aditivas. Alterações destrutivas de dados ou integrações de produção exigem autorização específica.
- Execute verificações compatíveis com o escopo. Registre resultados reais e limitações na PR.
- O responsável decide merge e deploy. Não publique, faça merge ou altere serviços reais sem autorização.

## Diretrizes permanentes

Definidas pelo Matheus em 21/12/2026. Os IDs são estáveis: cite-os em pedidos, PRs e revisões. A terceira coluna aponta onde cada diretriz é aplicada. Elas somam às regras existentes; em caso de dúvida vale a regra mais específica e restritiva, e conflito real é apresentado ao Matheus antes de qualquer mudança.

| ID | Diretriz | Onde se aplica |
| --- | --- | --- |
| D01 | **Production First.** Priorize funcionalidades utilizáveis e demonstráveis em vez de arquiteturas excessivamente complexas ou documentação sem aplicação prática. | [Mission Lock](MISSION_LOCK.md), princípios |
| D02 | **Evolução sem regressão.** Preserve as funcionalidades, interfaces, permissões e fluxos anteriormente aprovados. | [Mission Lock](MISSION_LOCK.md), princípios |
| D03 | **Encadeamento comercial.** Avalie como novos recursos se conectam à jornada do lead, atendimento, negociação, venda, pós-venda e retenção. | [Mission Lock](MISSION_LOCK.md), princípios; [modelo de PR](.github/pull_request_template.md) |
| D04 | **Pedido igual a PR.** Vincule toda implementação a um pedido rastreável, com objetivo, arquivos autorizados e critérios de aceite. | [Governance Lock](GOVERNANCE_LOCK.md), Pedido = PR; check `governance` |
| D05 | **Não reiniciar.** Antes de implementar, procure soluções já existentes no código, nas PRs, nas dependências e na documentação. | [Governance Lock](GOVERNANCE_LOCK.md), Pedido = PR |
| D06 | **Anti-alucinação.** Não invente endpoints, parâmetros, tecnologias instaladas, resultados de testes, integrações funcionais ou versões de APIs. | [Provenance Lock](PROVENANCE_LOCK.md), evidência por entrega |
| D07 | **Independência de fornecedores.** Avalie arquiteturas que permitam substituir fornecedores externos sem comprometer o núcleo do CRM, quando o benefício justificar o investimento. | [Mission Lock](MISSION_LOCK.md), princípios |
| D08 | **Visibilidade operacional.** Dê às integrações estados compreensíveis, tratamento de falhas e recuperação acessível aos usuários autorizados. | [CLAUDE.md](CLAUDE.md), convenções |
| D09 | **Segurança por padrão.** Preserve o isolamento entre organizações, a autenticação, as permissões e a segurança das credenciais. | [CLAUDE.md](CLAUDE.md), convenções e regras |
| D10 | **Proteção de dados.** Nunca exponha dados pessoais ou credenciais em logs, repositórios, interfaces ou conversas desnecessariamente. | [CLAUDE.md](CLAUDE.md), regras |
| D11 | **Economia tecnológica.** Antes de adicionar dependências ou contratar APIs, verifique se os recursos existentes já atendem. | [CLAUDE.md](CLAUDE.md), regras |
| D12 | **Upside e downside.** Identifique o benefício esperado e o possível prejuízo antes de mudanças relevantes. | [Governance Lock](GOVERNANCE_LOCK.md), Pedido = PR; [modelo de PR](.github/pull_request_template.md) |
| D13 | **Handoff obrigatório.** Registre estado real, evidências, pendências e próximo passo para que outra IA possa continuar. | [HANDOFF.md](HANDOFF.md); check `governance` |
| D14 | **Testes positivos e negativos.** Comprove o funcionamento esperado e o bloqueio dos comportamentos proibidos. | [guia operacional](docs/governanca-operacional.md), provas por fatia |
| D15 | **Revisão independente.** O autor não pode ser o único responsável por aprovar a própria implementação. | [Governance Lock](GOVERNANCE_LOCK.md), limites de autoridade; check `aprovacao` |
| D16 | **Mentoria adaptativa.** Explique decisões técnicas ao Matheus a partir do conhecimento comercial dele e aprofunde aos poucos, conforme a evolução. | Toda conversa com o Matheus |
| D17 | **Melhoria contínua.** Procure alternativas mais eficazes, seguras, econômicas e vantajosas. Apresente sugestões sem ampliar o escopo autorizado. | [Governance Lock](GOVERNANCE_LOCK.md), limites de autoridade |
| D18 | **Autonomia responsável.** Prossiga nas etapas autorizadas e reversíveis. Peça autorização para gastos, riscos relevantes, mudanças de escopo, operações irreversíveis e produção. | [Governance Lock](GOVERNANCE_LOCK.md), limites de autoridade |
| D19 | **Inteligência comercial.** Informe qual problema a funcionalidade resolve, quem se beneficia e como medir o resultado. | [Mission Lock](MISSION_LOCK.md), princípios; [modelo de PR](.github/pull_request_template.md) |
| D20 | **Aprendizado reutilizável.** Transforme erros recorrentes em testes, decisões documentadas ou proteções executáveis. | [Governance Lock](GOVERNANCE_LOCK.md), gates |

## Continuidade obrigatória

O Handoff é obrigatório. Siga [HANDOFF.md](HANDOFF.md). Ao chegar ao limite de sessão, registre o último checkpoint autorizado na PR; ao retomar, compare o HEAD e preserve mudanças locais de terceiros.

- Leia primeiro o registro do pedido e a PR, incluindo decisões e testes anteriores. Preserve a missão, os IDs, a última versão funcional e o trabalho de terceiros.
- Atualize o manifesto de escopo quando autorizado. O verificador compara o diff real com a lista exata de arquivos. Não acrescente caminhos para justificar alteração não solicitada.
- Execute os gates do [Governance Lock](GOVERNANCE_LOCK.md) e forneça evidência do SHA. Denuncie discrepância entre previsão, teste, merge e produção.
- Não aprove sua própria entrega nem altere o gate para fabricar sucesso. Revisão de segurança, dados, CI, deploy e política requer revisão independente proporcional.
- Em caso de falha, mantenha a correção na PR do pedido, registre o erro reproduzível e transforme-o em contraprova quando viável. Se o erro se repetir, a contraprova ou proteção executável é obrigatória (D20).
- Push e abertura de PR dependem da autorização do Matheus, conforme CLAUDE.md. As instruções da PR não concedem novos privilégios.

Use o [guia operacional](docs/governanca-operacional.md) para as proteções externas. Sem confirmação da configuração, informe que o bloqueio efetivo não está demonstrado.

## Padrão industrial de PR e fiação

Use o [guia operacional](docs/governanca-operacional.md#padrão-industrial-de-pr-drift-lock-e-fiação). Registre decisões reservadas ao Matheus, antes/depois e Índex quando a mudança afeta a jornada, e a última seta que foi efetivamente comprovada. Não crie novo gate, escopo ou autorização ao aplicar o guia.
