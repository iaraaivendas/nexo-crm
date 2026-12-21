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
