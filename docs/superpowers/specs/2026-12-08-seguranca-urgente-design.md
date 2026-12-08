# Segurança urgente antes do go-live (onda 1 da auditoria)

**Data:** 08/12/2026 · **Aprovado por:** Matheus, na conversa de 08/12 · **Base:** `docs/AUDITORIA.md` (itens 1, 2, 9 e 10, e o foco 3)

## Por quê

O go-live é em 10/12. A auditoria achou três problemas sérios:

1. um pedido sem login derruba o Nexo para todos os clientes;
2. a senha única do superadmin, sem segundo fator, abre todas as clínicas;
3. segredos e backups estão concentrados e sem cifra.

O Matheus pediu para fechar isso antes da subida, para que não haja quedas e para que nenhum cliente use o sistema além do que contratou.

## Objetivos

1. **Contra a queda:**
   - O webhook da Evolution confere o segredo da URL antes de ler o corpo. Sem o segredo, a resposta é 404, sem parsear nada.
   - O Caddy recusa corpo acima de 70 MB em `/webhooks/*` e acima de 20 MB no resto. A mídia da caixa vai até 16 MB.
2. **Superadmin:**
   - O segundo fator por app autenticador (TOTP, plugin `twoFactor` do Better Auth) é obrigatório. Sem ele ativo, nenhuma rota de superadmin responde e o superadmin não entra em organização. A resposta é `403 two_factor_required`, e a tela leva ao cadastro do app.
   - São gerados 10 códigos de reserva.
   - A sessão do superadmin vale no máximo 12 horas desde o login. Depois disso, a sessão é revogada.
   - Toda escrita que o superadmin faz dentro de uma organização entra na auditoria (`audit_log`). Hoje só a entrada fica registrada.
3. **Segredos e backup:**
   - Cada serviço do `docker-compose.prod.yml` recebe só as variáveis que usa, sem `env_file: .env`. A senha do superusuário do Postgres não chega à API nem ao worker.
   - O backup é cifrado com `age`, por chave pública. A chave privada fica só com o Matheus, fora do servidor.
   - O backup vai para um bucket separado da mídia, com token próprio.
   - O backup lê o banco com o papel `nexo_backup`, só de leitura, com BYPASSRLS. A senha do superusuário não é usada.
   - Sem a chave pública configurada, o backup falha e nunca envia dump sem cifra.
   - Token de redefinição de senha, id de convite e query string saem do log.
   - Em produção, a API não sobe sem `RESEND_API_KEY`.
4. **Clientes dentro do contratado:**
   - Convites, reativação de membro e criação de funil passam por uma trava por organização no banco (advisory lock na transação). O limite do plano não estoura com pedidos simultâneos.
   - A API de agentes tem limite de 120 eventos por minuto por chave, com resposta 429 e `Retry-After`.
   - Em `campos`, a API de agentes guarda só valores simples. Objeto e lista viram texto JSON, para não perder o evento da Ana.
   - A API de agentes grava só o evento validado, não o corpo bruto.
   - Papel de membro desconhecido vale como `usuario`, não como `admin`.
   - O Caddy envia `frame-ancestors 'none'`, `X-Frame-Options: DENY` e `Permissions-Policy`.

## Fora do escopo (onda 2)

- Um segredo de webhook por conexão e apikey obrigatória.
- CSP completa, primeiro em modo só-relatório.
- Segundo fator para quem não é superadmin.
- Card automático duplicado, contato @lid e eco de documento. Ficam no plano seguinte, que não é de segurança.

## Anti-objetivos

- Quebrar o fluxo da Ana no n8n. A API de agentes continua aceitando o que aceita hoje; só converte e limita.
- Travar o Matheus fora do sistema sem saída. Os códigos de reserva e o procedimento manual de recuperação ficam em `docs/operacao.md`.
- Enviar backup sem cifra, em qualquer caso.

## Restrições

- Migrations só aditivas: tabela `two_factor` e coluna `user.two_factor_enabled`.
- Nenhuma variável nova no código do navegador.
- Dependência nova só com motivo dito: um gerador de QR para a tela de cadastro do app autenticador, e o `age` na imagem do backup.
- Copy em pt-BR.

## Abordagens consideradas

- **Segundo fator:**
  - App autenticador (escolhido).
  - Código por e-mail: descartado, porque um e-mail vazado abriria as duas proteções.
  - Passkey: descartado, porque é trabalho demais para dois dias.
- **Backup:**
  - Chave pública no servidor e chave privada fora dele (escolhido).
  - Senha simétrica no servidor: descartada, porque quem invade o servidor abriria o backup.
- **Queda:**
  - Segredo antes do corpo, mais limite no Caddy (escolhido).
  - Webhook num processo separado: descartado por ora, porque é mais infraestrutura sem ganho proporcional.
- **Variáveis:**
  - Um `.env` só, lido pelo compose e repassado variável a variável (escolhido): cada segredo mora num lugar.
  - Um arquivo por serviço: descartado, porque duplicaria segredos.

## Deixado para quem constrói

- Nomes de arquivos, testes e mensagens. Siga o padrão vizinho.
- O desenho exato das telas de código e de cadastro do app, no estilo das telas de login atuais.
