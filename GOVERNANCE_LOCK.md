<!-- id: NEXO-GOV-001 -->
# Governance Lock

## Pedido = PR

1. Registre o pedido original em um arquivo novo `governance/requests/NEXO-REQ-<número>.json`. Use um ID livre, missão, repositório, PR, SHA da base, origem, objetivo, benefício, possível prejuízo (D12), arquivos exatos, exclusões, risco, aceite e reversão. Para iniciar, reserve o ID e abra a PR quando autorizado. Complete o número antes da revisão.
2. Confira o [Mission Lock](MISSION_LOCK.md), o [INDEX](INDEX.md), a especificação, o código, as dependências, o histórico e PRs abertas, para aproveitar o que já existe (D05). Trabalhe em branch própria atualizada a partir da base.
3. A PR reúne um pedido e seus commits. Ao retomar a mesma PR, conserve o ID. Uma nova PR recebe um novo ID, mesmo quando retoma um pedido anterior, e cita a origem.
4. Atualize base ou escopo apenas com revalidação e revisão. O escopo permitido deve listar exatamente os arquivos do diff, inclusive o próprio registro. Renomeações contam os caminhos antigo e novo.
5. Registre resultados e limitações no corpo da PR. Nenhum campo ou texto de aprovação no manifesto equivale à revisão GitHub por uma identidade autorizada. O check `aprovacao` só passa quando essa revisão cobre o conteúdo atual do manifesto, das regras, dos verificadores e das rotinas do GitHub; ampliar o escopo ou mudar uma regra depois disso exige nova aprovação.
6. Matheus decide merge e deploy. Registre o SHA implantado e a saúde em separado.

## Limites de autoridade

Permissões da plataforma e autorização explícita do Matheus delimitam toda ação. [CLAUDE.md](CLAUDE.md), esta governança, o Mission Lock e decisões aprovadas devem ser lidos em conjunto. A especificação e o pedido delimitam o trabalho; sugestões de IAs são propostas. Conflitos suspendem somente a ação afetada. Não reinterprete um novo prompt como emenda automática a um lock. Matheus aprova mudanças de política e escopo. Etapa autorizada e reversível segue sem novo pedido (D18); gasto, risco relevante, mudança de escopo, operação irreversível e produção param e aguardam autorização. Isso não dispensa o pedido do Matheus para push, PR e merge. Alternativa melhor é apresentada como sugestão, sem executá-la (D17). Permanecem as regras originais de produção, integração Ana/Evolution, preços, segredos e migrações aditivas. Agentes não devem ter credenciais administrativas ou de produção.

## Gates

| Gate | Controle | Evidência |
| --- | --- | --- |
| G0 | Pedido, missão e base | Manifesto novo vinculado à PR, base atual |
| G1 | Escopo e continuidade | Diff exato validado; revisão de benefício e impacto |
| G2 | Locks, IDs e índice | Verificador documental e contraprovas |
| G3 | Engenharia | CI existente, lint, typecheck, testes, build e E2E |
| G4 | Segurança e dados | Contraprovas proporcionais a permissões, RLS, integrações e migrações |
| G5 | Coliseu e Red Team | Revisão independente do SHA, riscos, reversão; controles modificados exigem revisão específica |
| G6 | Integração | Matheus autoriza merge após checks obrigatórios, revisão e base atualizados |
| G7 | Produção | Autorização específica, SHA/artefato, saúde, evidência e recuperação |

Risco R0 documental, R1 mudança localizada, R2 contrato/gates/API/dados/permissões, R3 produção ou impacto irreversível. Use a maior classificação aplicável. O autor propõe a classificação; o revisor verifica. PASS exige evidência; FAIL exige correção; RETEST exige nova execução; BLOCKED indica dependência ou evidência ausente. Uma checagem local nunca substitui a execução do CI nem aprovação externa. A alteração de CI desta PR é R2.

Os gates G0–G2 possuem verificadores em [governance.yml](.github/workflows/governance.yml). G3 usa [ci.yml](.github/workflows/ci.yml). Os demais dependem de revisão e de controles externos descritos em [governança operacional](docs/governanca-operacional.md). O conteúdo das políticas tem registro em `policyDigests`, no verificador documental, e só muda junto com ele. A própria PR consegue modificar a rotina que a verifica: proteja a `main` no GitHub e exija revisão independente. Não altere testes, gates ou classificação para obter um PASS artificial. Erro conhecido que se repete vira teste ou proteção executável; instrução em texto, sozinha, não encerra a correção (D20). Verificação omitida, pulada, antiga ou sem evidência não é aprovação.

## Handoff

O Handoff é obrigatório em toda PR. O [HANDOFF.md](HANDOFF.md) é o procedimento permanente. A descrição da PR registra o último checkpoint, citando o commit atual, e o histórico de continuidade. Sem recibo completo e atualizado, o check `governance` falha. O estado não deve ser duplicado em outra fila.

Na descrição da PR, mantenha pedido e origem, missão, base e SHA atual, objetivo e exclusões, arquivos e critérios, evidências de testes, riscos, reversão, resultado da revisão e próximo passo. Ao trocar de IA, leia a PR e o diff antes de executar. Reaproveite evidências válidas do mesmo SHA e só repita quando o código, ambiente ou requisito mudar. Não crie tarefas nem responsáveis fictícios. Não confunda revisão técnica com autorização do Matheus.
