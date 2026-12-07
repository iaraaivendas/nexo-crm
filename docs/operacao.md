# Operação do Nexo em produção

Como o CRM roda na VPS, como atualizar, voltar versão, ver erros e restaurar backup.
Comandos rodam na VPS, na pasta `/opt/nexo`. Conexão: sempre pelo `ssh-servidor.ps1`
(nunca copie IP, senha ou chave para cá).

## O que roda

Tudo sobe com `docker compose -f docker-compose.prod.yml`. Abaixo, `dc` é esse comando; para usar o atalho na VPS:
`alias dc='docker compose -f /opt/nexo/docker-compose.prod.yml'`.

| Serviço | O que faz |
|---|---|
| `web` | Caddy: HTTPS automático de `crm.iaraautomacoes.com.br`, serve a interface e repassa `/api`, `/ws` e `/webhooks` para a API |
| `api` | API (Fastify): login, telas, webhook da Evolution, API dos agentes |
| `worker` | Filas: processa mensagens recebidas, envia mensagens, sincroniza o Google Agenda |
| `postgres` | Banco. O app entra como `nexo`, sem superusuário, para o isolamento entre clientes (RLS) valer |
| `redis` | Filas e tempo real |
| `backup` | `pg_dump` diário às 3h (horário de Brasília) para o R2, guarda 30 dias |

Imagens: `ghcr.io/iaraaivendas/nexo-crm/<serviço>`, publicadas pelo workflow **Deploy** do GitHub.

## Primeira instalação (uma vez)

1. VPS com Docker. Portas 80 e 443 livres (nenhum outro proxy nelas).
2. DNS: registro `A` de `crm.iaraautomacoes.com.br` para o IP da VPS, **nuvem cinza** (só DNS) no Cloudflare,
   para o Caddy emitir o certificado.
3. `mkdir -p /opt/nexo` e criar `/opt/nexo/.env` (modelo abaixo), com permissão `600`.
4. No GitHub do repositório, em *Settings → Environments → production*, criar os secrets
   `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` (chave privada só de deploy) e
   `DEPLOY_KNOWN_HOSTS` (saída de `ssh-keyscan` da VPS, conferida). Marque a aprovação obrigatória
   do ambiente se quiser um clique de confirmação a cada deploy.
5. Rodar o workflow **Deploy** (abaixo). Ele copia o compose, sobe banco e Redis, aplica as migrações e sobe o resto.
6. Criar o superadmin: `dc run --rm api node --import tsx apps/api/scripts/seed-superadmin.ts`
   (usa `SUPERADMIN_EMAIL`; chega um e-mail para criar a senha).
7. Conferir: `https://crm.iaraautomacoes.com.br/api/health` responde `{"ok":true,...}`.

### Modelo do `.env` de produção

```bash
# Banco: duas senhas fortes e diferentes, em hex para caber na URL do banco (openssl rand -hex 32)
POSTGRES_PASSWORD=
NEXO_DB_PASSWORD=

# 32 bytes em base64 (openssl rand -base64 32). Nunca troque depois: os tokens guardados dependem dela.
APP_ENCRYPTION_KEY=
BETTER_AUTH_SECRET=
BETTER_AUTH_URL=https://crm.iaraautomacoes.com.br
SUPERADMIN_EMAIL=

RESEND_API_KEY=
MAIL_FROM="Nexo CRM <nao-responda@iaraautomacoes.com.br>"

EVOLUTION_BASE_URL=
EVOLUTION_GLOBAL_APIKEY=
EVOLUTION_WEBHOOK_SECRET=

# Mídia e backup no R2 (bucket privado)
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET=

GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
```

`DATABASE_URL` e `REDIS_URL` não entram aqui: o compose monta os dois.

## Atualizar (deploy)

No GitHub: **Actions → Deploy → Run workflow**, escolha a branch e confirme. Ou crie uma tag
`prod-AAAA-MM-DD` na versão que vai subir. O workflow:

1. constrói as imagens e publica no ghcr.io com o hash do commit;
2. na VPS, baixa as imagens, aplica as migrações do banco e reinicia os serviços;
3. espera `/api/health` responder.

A versão no ar fica anotada em `/opt/nexo/deployed.env`.

**Plano B (sem GitHub Actions):** na VPS, `export NEXO_TAG=<hash>` e rode os mesmos passos à mão:
`dc pull`, `dc up -d --wait postgres redis`,
`dc run --rm --no-deps api node --import tsx packages/db/src/migrate.ts`, `dc up -d`.

## Voltar uma versão

As migrações só acrescentam (nunca apagam), então a versão anterior roda no banco novo:

```bash
cd /opt/nexo
NEXO_TAG=<hash anterior> dc up -d api worker web
```

O hash anterior aparece no histórico do workflow Deploy.

## Ver o que está acontecendo

- Estado dos serviços: `dc ps`
- Logs: `dc logs -f --tail 200 api` (troque por `worker`, `web`, `backup`)
- Reiniciar um serviço: `dc restart worker`
- Tela **Saúde** (superadmin): instâncias do WhatsApp, filas e webhooks com erro.
  Um evento com erro pode ser **reprocessado** ali mesmo, depois de corrigir a causa.

## Backup e restauração

- Backup roda sozinho às 3h. Conferir: `dc logs backup` mostra `backup ok: ...`, e o arquivo
  `backups/nexo-AAAA-MM-DD-0300.sql.gz` aparece no bucket do R2.
- Backup na hora (antes de algo arriscado): `dc run --rm backup now`.
- Restaurar (num banco **vazio**, nunca por cima do de produção sem decidir antes):
  1. baixe o arquivo do R2;
  2. `dc stop api worker`;
  3. `gunzip -c nexo-....sql.gz | dc exec -T postgres psql -U postgres -d <banco vazio>`;
  4. confira os dados, aponte o app para o banco restaurado e `dc up -d`.

## Não fazer

- Não editar o `.env` com o app rodando sem reiniciar `api` e `worker` depois.
- Não trocar `APP_ENCRYPTION_KEY`: os tokens do WhatsApp e do Google ficam ilegíveis.
- Não apagar volumes (`dc down -v`): apaga o banco.
