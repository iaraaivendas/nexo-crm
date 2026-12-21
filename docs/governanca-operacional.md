<!-- id: NEXO-OPS-001 -->
# Proteção do GitHub e da produção

O workflow [governance.yml](../.github/workflows/governance.yml) executa verificações sem credenciais de produção e sem instalar dependências do CRM. Ele complementa [ci.yml](../.github/workflows/ci.yml), que continua executando a suíte existente. A execução automática não torna um check obrigatório sozinha. Em pull requests, o job valida os documentos e o contrato de escopo sobre o SHA da branch submetida e o payload oficial do evento; o CI existente mantém seus testes de integração. As regras propostas abaixo devem invalidar revisões quando os commits mudam e exigir que a branch esteja atualizada antes do merge.

## Ativação pelo Matheus

Checklist a confirmar na interface do GitHub. Com o repositório público, a proteção da `main` e as revisões obrigatórias estão disponíveis no plano gratuito; em repositório privado de conta pessoal, dependem de plano pago. Até serem ligadas e testadas, os checks avisam, mas não impedem o merge:

1. Em Settings → Rules → Rulesets (ou Branches), proteger `main`. Exigir PR, bloquear push direto, force-push e exclusão. Evitar permissões de bypass nas identidades das IAs.
2. Após a primeira execução real dos workflows, selecionar os checks exibidos pelo GitHub correspondentes aos jobs `governance`, `aprovacao`, `checks` e `e2e` como verificações obrigatórias. Exigir base atualizada antes de integrar. Uma eventual fila de merge exige, em mudança futura revisada, configurar os workflows para o evento `merge_group`. Um check ausente, ignorado, pendente ou sem evidência do SHA pertinente não é aprovação. Selecionar a origem confiável do check quando disponível.
3. Exigir revisão por pessoa independente do autor, resolução das conversas e invalidar aprovações antigas após novas alterações. Agentes não aprovam a própria entrega.
4. Revisar com atenção especial mudanças em `.github/workflows/`, scripts de validação, locks, configuração de permissões e instruções de agentes. Configurar CODEOWNERS com usuários reais e revisão exigida quando houver equipe ou responsável confirmado. Não atribuir propriedade a um login inventado. Uma PR que altera o seu próprio verificador pode fabricar um PASS; no bootstrap é indispensável revisar o diff dos controles manualmente. Depois, exigir a revisão de proprietários desses controles e, quando o plano permitir, usar um workflow obrigatório mantido em referência protegida fora do alcance do autor. Nenhum autor de PR deve poder editar a regra externa que exige esse resultado.
5. Em Settings → Actions → General, configurar o token padrão com leitura, limitar ações de terceiros e rejeitar permissão de aprovação de PR por GitHub Actions. As exceções específicas necessárias para o workflow de deploy devem ter escopo mínimo.
6. Conferir os secrets de implantação, seus titulares e onde são armazenados. Agentes recebem credenciais de desenvolvimento restritas. Chaves SSH de produção, credenciais de banco e tokens de integração reais ficam fora do alcance de agentes e workflows de PR.
7. Confirmar o ambiente `production` e restrições de branches e tags. Para uma primeira proteção simples, permitir apenas `main`; impedir tags de produção até implementar e revisar a checagem de sua origem, autorização e CI aprovado. Ativar revisor obrigatório independente e proibir bypass se disponíveis no plano. Se exigência de revisão ou isolamento do ambiente não existir no plano, manter o acesso à produção com o Matheus e estabelecer controle externo efetivo antes de declarar este gate aprovado.

### Como aprovar o escopo de uma PR

1. Abra a PR, entre em **Files changed**, confira o manifesto em `governance/requests/` e os arquivos protegidos listados pelo check `aprovacao`.
2. Clique em **Review changes**, marque **Approve** e confirme em **Submit review**.
3. Em **Checks**, abra `aprovacao` e clique em **Re-run failed jobs**. O check lê a aprovação e fica verde.

No check `aprovacao`, commits seguintes dentro do escopo não derrubam a aprovação. Se a opção do item 3, que invalida aprovações antigas, estiver ligada no GitHub, qualquer commit novo derruba, e é preciso aprovar de novo antes do merge. Mudança no manifesto, em um lock, em um verificador ou em `.github/` derruba, e o check lista o que mudou. Quem aprova é a conta do Matheus (`iaraaivendas`). O GitHub não permite que o autor aprove a própria PR, portanto a PR aberta pela conta do Matheus é aprovada pela `Suamarcanotopo`, incluída por decisão dele em 21/12/2026; em qualquer outra PR, o voto dela não conta. As duas contas estão em `scripts/check-request.mjs`. Essa aprovação trata só de escopo e regras; merge e deploy continuam com o Matheus. O voto é da pessoa dona da conta, nunca de uma IA que a use, porque o GitHub não distingue as duas: use uma conta separada para as IAs.

O escopo é julgado pela versão de `check-request.mjs` que está na `main` no momento da execução, e não pela versão da PR. Enquanto a `main` não tem o verificador, vale o da própria PR, com revisão manual.

Para reverter uma PR já integrada, abra uma PR nova com manifesto próprio e mantenha o manifesto antigo: ele é histórico, e o check recusa a PR que o apaga. A rotina `governance.yml` continua vindo da PR: só os checks obrigatórios do GitHub e a revisão impedem que ela seja esvaziada.

Uma aprovação registrada por comentário na PR não ativa nenhuma dessas configurações. Regras de branches, ambientes e revisores de implantação têm disponibilidade e limitações por plano e visibilidade. Confira o que está de fato ativo e, onde não existir suporte, não declare proteção automática. A edição de texto da PR pode disparar nova validação documental, mas o escopo aprovado deve estar versionado e revisado no commit. Não confie em texto de comentário que o autor pode editar. Não se deve usar secrets de produção em testes de PR, nem `pull_request_target` para executar código do PR.

## Deploy atual e limites

A base tem [deploy.yml](../.github/workflows/deploy.yml) acionável manualmente em uma branch e também por tags `prod-*`. Ela usa imagens com tag SHA, migração no servidor e health check. A presença de `environment: production` no YAML não demonstra que o ambiente está protegido. Não altere gatilhos, scripts de implantação, credenciais ou serviços no escopo de documentação sem autorização específica.

Para endurecer o deploy em uma PR própria, a menor opção é permitir execução manual apenas em `main` e restringir o ambiente de produção a `main`. O fluxo deve recusar antes de publicar imagens um commit que não tenha os checks exigidos aprovados no SHA exato. Se a estratégia de tags for necessária, exigir tags protegidas, criadas por responsável autorizado, apontando para commit aprovado pertencente a `main`; comprovar o CI daquele SHA e a revisão de produção. Nenhuma tag gerada por IA deve disparar automaticamente produção. Os comandos manuais de contingência descritos em [operacao.md](operacao.md) também exigem autorização e a versão aprovada e verificada. O health check atual indica que a API respondeu; isso não demonstra por si só qual SHA está ativo. Confirme o arquivo `/opt/nexo/deployed.env` e os IDs/digests de imagens efetivamente executadas por acesso autorizado antes de registrar a implantação. Um workflow modificado em outra branch ou uma tag antiga pode ignorar verificações do YAML; por isso, a regra externa de acesso ao ambiente e à credencial de produção continua indispensável.

## Prova para liberar

| Teste | Aceite |
| --- | --- |
| PR válida | Check `governance` executa e passa junto aos checks existentes |
| PR com documento obrigatório ausente ou inválido, ou arquivo fora do contrato aprovado | Check falha e o GitHub impede merge |
| PR sem recibo de Handoff completo e atual | Check `governance` falha |
| PR sem aprovação do escopo, ou com escopo, regra ou verificador alterado depois dela | Check `aprovacao` falha e lista os arquivos |
| PR com alteração posterior à aprovação | Aprovação fica inválida e nova avaliação é exigida |
| Push direto por identidade de agente | GitHub recusa |
| Deploy de ref não autorizada | Bloqueio em ambiente isolado ou teste de política sem acesso a produção |
| Deploy de SHA sem CI aprovado | Bloqueio antes de credenciais ou publicação em produção, após implementação do controle |
| Restauração | Backup e rollback exercitados e documentados em ambiente isolado, sem destruir dados reais |

Registrar a URL do check, SHA, evidência da regra, resultado e restrições verificadas. Não repetir um teste invasivo em produção para demonstrar o bloqueio. As regras de acesso precisam ser verificadas pelo proprietário do repositório antes do merge/deploy.

## Fontes oficiais

- [Regras de repositório](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
- [Ambientes para implantação](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
- [Proteções de implantação](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)
- [Execuções de workflow via API](https://docs.github.com/en/rest/actions/workflow-runs)

O check de escopo bloqueia arquivos de ambiente privados e novos links simbólicos/submódulos. Não substitui scanner de segredos, análise de dependências ou revisão humana. Mudanças de ativos legítimas conservam o ID e atualizam o caminho e o verificador em revisão específica.

## Trabalho com IAs

ECP coordena contexto, etapas e risco. ASE define o contrato; Governance Guard protege as decisões; Wiring identifica impactos; SIN GitHub Flow controla continuidade; TraceProof orienta evidências; CyberSec e Data Integrity avaliam segurança e dados. Coliseu revisa a solução por especialidade e Red Team procura contraprovas. Essas competências foram aplicadas como metodologia nesta revisão. Não há instalação automática das skills ou obrigação de usar um modelo específico.

Matheus pode entregar a qualquer IA a seguinte orientação, informando a tarefa e a PR quando existir.

> Trabalhe exclusivamente no repositório informado e no pedido autorizado. Leia AGENTS, CLAUDE, Mission Lock, Assets Lock, Provenance Lock, Governance Lock e INDEX. Confirme main, branch, SHA e PR existentes. Registre um ID do pedido, escopo exato, exclusões, benefício e aceite. Continue a PR existente quando for o mesmo pedido; não reinicie o trabalho. Faça a menor mudança que atende o pedido, preserve o funcionamento, execute os testes proporcionais e publique recibo vinculado ao SHA. Informe as verificações pendentes. Não exponha segredos, não mexa em produção, não altere gates para passar, não aprove sua própria entrega. Solicite revisão independente e aguarde Matheus para merge e autorização específica de produção.

Para riscos de segurança e dados, reaproveite os testes presentes em `apps/api/test/isolation.test.ts`, `packages/db/test/rls.test.ts`, `role-guard.test.ts`, `webhook-evolution.test.ts` e `realtime.test.ts`, conforme o impacto. Confira o caminho e a versão atual antes de executar. O teste negativo deve demonstrar que o comportamento proibido falha; a jornada válida deve passar. Para alterações de integração e produção, use clone/teste isolado, nunca dados reais ou envio externo sem autorização.

Métricas para as próximas cinco PRs: quantidade de desvios bloqueados, ciclos de correção por pedido, tempo até revisão, regressões e incidentes. Compare com a linha de base anterior se houver dados confiáveis. Se os gates impedirem entregas válidas, reproduza o falso positivo e ajuste o critério por PR revisada, sem desativar proteção.

## Padrão industrial de PR, Drift Lock e fiação

Este adendo orienta a revisão, sem endurecer o CI e sem pedir aprovação por microcommit. Mission Lock e decisões do Matheus prevalecem. Uma fatia autorizada, reversível e em branch pode continuar; se houver decisão material, congele só a parte afetada. O autor não aprova a própria entrega.

**Títulos:** `[Matheus decidir] Correção:`, `Melhoria:` ou `Nova oportunidade:` se for necessária uma decisão; `[Matheus responder]` para dado faltante; `[Atenção] Erro confirmado:` com evidência; `[Bloqueado]`, `[Em execução]`, `[Pronto para revisão]` e `[Informativo]` para marcos. Adaptar o nome ao responsável registrado. Não duplicar notificações nem cobrar decisões respondidas.

**Corpo da PR:** ID do pedido e da missão, base/HEAD, executor e revisor, o que muda e o que fica intacto, decisão exata/alternativas se necessária, fiação, contraprovas, retorno e próximo responsável. Informar o que não foi testado. Manter um pedido por PR e o manifesto com os caminhos exatos; cada fatia entra em `slices`, no manifesto, com tipo, responsável, revisor e caminhos. Aprovar uma fatia não libera a próxima, o merge nem o deploy. Registrar uma fatia nova muda o manifesto e, por isso, pede nova aprovação do conteúdo.

**Drift e fiação:** compare objetivo e escopo, design/Índex/jornada, arquitetura, contrato/IDs, dados/permissões, ambiente/configuração e SHA da evidência. Mapeie `ação/tela → API → organização e ID → persistência → fila/worker/conector → retorno/erro`. Declare a última seta comprovada; HTTP 200 não prova processamento ou entrega. Conexão nova tem propósito, responsável e tratamento de falha/reenvio; a retirada não pode deixar vínculos órfãos. Preservar IDs e procedência; não expor dados de organização ou cliente em evidência pública.

**Provas por fatia:** em alteração visual ou de fluxo, mostre antes/proposta/depois no mesmo cenário fictício, SHA, referência/diff do Índex ou `SEM ALTERAÇÃO`, e o que precisa continuar funcionando. Use o teste positivo, a regressão mais relevante e uma contraprova do risco alterado (por exemplo, isolamento entre organizações e reenvio sem duplicação). Em teste de tela, espere pela condição que o usuário percebe, nunca por um tempo fixo, e não chame uma falha de instável sem reproduzi-la. Declare `PASS/FAIL/NOT_RUN/N/A`. Separe CI, instalação e produção. Bloqueios e aprovação de implantação continuam os vigentes.

Não disparar mensagens reais, executar a Ana, trocar provedor de WhatsApp, mudar Google Calendar/n8n ou aplicar migração por causa deste adendo. Testar fora de produção, com fixtures, preservar o caminho de volta e aguardar autorização específica para integrações e produção.
