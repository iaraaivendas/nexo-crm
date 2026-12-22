# Sentry e Resend — requisitos do Matheus (17/12/2026)

Respostas do questionário, antes do desenho. O plano vem depois do teste real da Uazapi (prioridade decidida pelo Matheus).

## Sentry (monitorar erros e desempenho)

- **O que vigiar:** erros no servidor (API e worker), erros na tela do usuário, lentidão (desempenho) e gravação da sessão no erro.
- **Gravação da sessão (LGPD):** mascarar todo texto e todo campo. A gravação mostra cliques e telas, nunca conversa, nome ou telefone.
- **Quem recebe o aviso:** só a equipe I.Ara, por e-mail. Os clientes nunca veem o Sentry.
- **Situação atual:** o guia `docs/guia-conectar-servicos.md` deixava o Sentry fora da v1. O Matheus já tem um `SENTRY_DSN` guardado em `C:\Users\Matheus\.credenciais\sentry.env`.

## Resend (e-mails automáticos)

- **Hoje o Nexo já manda pelo Resend:** convite de usuário, troca de senha e código de acesso (`apps/api/src/lib/mail.ts`, `RESEND_API_KEY`, `MAIL_FROM`).
- **Novos e-mails pedidos:**
  - avisos ao vendedor (ex.: lead novo atribuído, conversa esperando resposta, tarefa da agenda vencendo);
  - resumo para o gestor;
  - e-mails da I.Ara para os clientes (ex.: boas-vindas, WhatsApp desconectado, limite do plano chegando).
- **Pedido do Matheus:** montar um planejamento dos e-mails fundamentais para os usuários do Nexo.
- **Remetente:** domínio da I.Ara (`nao-responda@iaraautomacoes.com.br`).
- **Controle:** cada usuário liga e desliga cada tipo de aviso numa tela "Notificações", com tudo ligado por padrão e um link "parar de receber" em cada e-mail.
- **Resumo do gestor:** o gestor escolhe a frequência (diário, semanal ou desligado).
- **Fora do escopo:** e-mail de marketing para os leads dos clientes.
