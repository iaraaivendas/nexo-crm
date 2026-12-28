<!-- id: NEXO-PRV-001 -->
# Provenance Lock

## Base documentada

- Repositório [iaraaivendas/nexo-crm](https://github.com/iaraaivendas/nexo-crm).
- Referência inicial da documentação [commit 9c8535a](https://github.com/iaraaivendas/nexo-crm/commit/9c8535af875a148c855907e6fb02f0888a999ba2).
- Fonte funcional [docs/SPEC.md](docs/SPEC.md).
- Decisões históricas [docs/decisoes-v1.md](docs/decisoes-v1.md).
- Plano [docs/PLANO.md](docs/PLANO.md) e auditoria [docs/AUDITORIA.md](docs/AUDITORIA.md).
- A [PR #1](https://github.com/iaraaivendas/nexo-crm/pull/1) é uma linha de trabalho separada. Seu conteúdo e suas verificações podem mudar.

## Evidência por entrega

Registre na PR um ID `NEXO-EVD-<número>`, o ID do pedido, o SHA exato testado, ambiente, comando, resultado e link do log. Identifique a origem de cada decisão e seu estado de aprovação. Diferencie proposta, implementação, teste e implantação.

Endpoint, parâmetro, versão de API, tecnologia instalada e integração funcional só entram como fato quando conferidos no código, na documentação oficial ou em uma execução, com a fonte citada (D06). O que não foi conferido é declarado como não verificado.

Datas de planos e auditorias descrevem o momento em que foram escritos. Revalide o código e os resultados atuais antes de declarar uma correção concluída. Não inclua segredos, dados de pacientes ou credenciais nos registros.

## Recibos e reutilização

O log autenticado do CI prevalece sobre relato textual. Registre o SHA da execução, ambiente, URL do run, comandos, resultado e restrições. Um hash identifica bytes e não prova autoria, sucesso ou aprovação. Um build não prova implantação; saúde HTTP não prova versão. A publicação deve vincular commit, imagem/artefato, versão em execução e saúde. Em nova revisão ou novo SHA, invalide evidências afetadas. Nunca escreva PASS para execução indisponível.
