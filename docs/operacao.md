# Operação do Nexo em produção

Como o CRM roda na VPS, como atualizar, voltar versão, ver erros e restaurar backup.
Comandos rodam na VPS, na pasta `/opt/nexo`. Conexão: sempre pelo `ssh-servidor.ps1`
(nunca copie IP, senha ou chave para cá).

## O que roda

Tudo sobe com `docker compose -f docker-compose.prod.yml`. Abaixo, `dc` é esse comando com os dois
arquivos de variáveis. Atalho na VPS (ponha no `~/.bashrc` de quem opera):

```bash
alias dc='docker compose -f /opt/nexo/docker-compose.prod.yml --env-file /opt/nexo/.env --env-file /opt/nexo/deployed.env'
```

O `.env` tem os segredos; o `deployed.env` tem só a versão no ar (`NEXO_TAG=<hash do commit>`),
escrita pelo deploy. As imagens são publicadas só com o hash (não existe `latest`), então sem
`NEXO_TAG` o compose para com "defina NEXO_TAG" em vez de subir uma versão qualquer. Um `NEXO_TAG=...`
na frente do comando vale mais que os dois arquivos. Antes do primeiro deploy o `deployed.env` não existe
e o atalho falha; o deploy cria o arquivo (no plano B, `touch /opt/nexo/deployed.env` na primeira vez).

| Serviço | O que faz |
|---|---|
| `web` | Caddy: HTTPS automático de `crm.iaraautomacoes.com.br`, serve a interface e repassa `/api`, `/ws` e `/webhooks` para a API |
| `api` | API (Fastify): login, telas, webhook da Evolution, API dos agentes |
| `worker` | Filas: processa mensagens recebidas, envia mensagens, sincroniza o Google Agenda |
| `postgres` | Banco. O app entra como `nexo`, sem superusuário, para o isolamento entre clientes (RLS) valer |
| `redis` | Filas e tempo real |
| `backup` | `pg_dump` diário às 3h (horário de Brasília) para o R2, guarda 30 dias. Sem R2 configurado ele não sobe direito (fica reiniciando) |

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
7. Para cada organização que usa a Ana: criar a organização no superadmin e copiar o id dela, que é o fim do endereço
   da página da organização (`/superadmin/organizacoes/<id>`),
   e criar o funil "Atendimento Ana" (etapas RA-15, padrão, card automático):
   `dc run --rm api node --import tsx apps/api/scripts/seed-ra15.ts <id da organização>`.
   Rodar de novo não duplica: o comando avisa que o funil já existe.
8. Conferir: `https://crm.iaraautomacoes.com.br/api/health` responde `{"ok":true,...}`.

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

**Plano B (sem GitHub Actions):** as imagens do hash precisam já estar no ghcr.io (o job `images` do
workflow publicou). Na VPS, com um token do GitHub só com `read:packages`:

```bash
cd /opt/nexo
T=<hash do commit>
docker login ghcr.io -u <usuário do GitHub>          # cola o token quando pedir
NEXO_TAG=$T dc pull; docker logout ghcr.io
NEXO_TAG=$T dc up -d --wait postgres redis
NEXO_TAG=$T dc run --rm --no-deps api node --import tsx packages/db/src/migrate.ts
NEXO_TAG=$T dc up -d --remove-orphans
echo "NEXO_TAG=$T" > deployed.env                  # só depois que tudo subiu
```

## Voltar uma versão

As migrações só acrescentam (nunca apagam), então a versão anterior roda no banco novo:

```bash
cd /opt/nexo
echo "NEXO_TAG=<hash anterior>" > deployed.env
dc pull api worker web backup    # se reclamar de acesso: docker login ghcr.io (token read:packages) antes, docker logout depois
dc up -d
```

O hash anterior aparece no histórico do workflow Deploy. Gravar no `deployed.env` (e não só
`NEXO_TAG=... dc up`) é o que impede o próximo `dc up` de voltar sem querer para a versão com problema.

## Ver o que está acontecendo

- Estado dos serviços: `dc ps`
- Logs: `dc logs -f --tail 200 api` (troque por `worker`, `web`, `backup`)
- Reiniciar um serviço: `dc restart worker` (só reinicia; mudanças no `.env` pedem o comando de "Não fazer")
- Tela **Saúde** (superadmin): instâncias do WhatsApp, filas e webhooks com erro.
  Um evento com erro pode ser **reprocessado** ali mesmo, depois de corrigir a causa.
  "Eventos parados" são os que chegaram há mais de 5 min e ainda não foram processados: o worker
  devolve esses eventos à fila sozinho a cada minuto. Se o número não baixar, o worker está parado
  (`dc ps`, `dc logs --tail 200 worker`). Mensagens presas em "enviando" por mais de 2 min viram
  "falhou" (com "tente de novo") pelo mesmo worker.
- A tabela `webhook_events` guarda o corpo bruto de cada webhook, inclusive mídia em base64 (até
  64 MB por evento). Ainda não há limpeza automática dos eventos já processados: acompanhe o tamanho
  do banco e, se crescer demais, peça a rotina de retenção (pendência da v1.1 no `docs/PLANO.md`, Task 33; não apague à mão).

## Backup e restauração

- Backup roda sozinho às 3h. Conferir: `dc logs backup` mostra `backup ok: ... (N bytes)`, e o arquivo
  `backups/nexo-AAAA-MM-DD-0300.sql.gz` aparece no bucket do R2. O script só apaga os backups com mais
  de 30 dias depois que o do dia chegou inteiro (dump completo e mesmo tamanho no R2); se algo falha,
  o log mostra `backup falhou` e nada antigo é apagado.
- Backup na hora (antes de algo arriscado): `dc run --rm backup now`.

### Restaurar

Sempre num banco **novo** ao lado do de produção; a troca é um passo separado e só depois de conferir.

1. Baixe o arquivo do R2 para `/opt/nexo` (painel do Cloudflare ou `rclone`) e confira que abre:
   `gunzip -t nexo-AAAA-MM-DD-HHMM.sql.gz`.
2. Crie o banco vazio, com o dono certo (o app entra como `nexo`):

   ```bash
   dc exec -T postgres psql -U postgres -c "CREATE DATABASE nexo_restore OWNER nexo"
   ```

3. Restaure como `nexo` (assim as tabelas ficam dele e o RLS continua valendo). O dump liga o RLS
   depois de carregar os dados, então a carga não é barrada; qualquer erro desfaz tudo:

   ```bash
   gunzip -c nexo-AAAA-MM-DD-HHMM.sql.gz \
     | dc exec -T postgres psql -v ON_ERROR_STOP=1 --single-transaction -U nexo -d nexo_restore
   ```

4. Confira: `dc exec -T postgres psql -U postgres -d nexo_restore -c "select count(*) from organization"`
   (e o que mais fizer sentido, como mensagens do último dia).
5. Para trocar de verdade (com o app parado, alguns minutos fora do ar):

   ```bash
   dc stop api worker
   dc exec -T postgres psql -U postgres -c "ALTER DATABASE nexo RENAME TO nexo_antigo"
   dc exec -T postgres psql -U postgres -c "ALTER DATABASE nexo_restore RENAME TO nexo"
   dc up -d api worker
   ```

   Guarde o `nexo_antigo` até ter certeza; para desfazer, renomeie de volta do mesmo jeito.

## Antes de pôr clientes no ar (bloqueia o go-live)

- **R2 configurado** no `.env` e um `dc run --rm backup now` terminando com `backup ok`. Sem R2,
  o serviço de backup só reinicia, não há cópia do banco fora da VPS, e as mídias recebidas ficam só
  no volume `nexo_data`, que também não tem backup.
- **Uma restauração de verdade testada**: o backup do passo acima restaurado num banco separado
  (seção "Restaurar", passos 1 a 4), conferido e depois apagado. Backup que nunca foi restaurado não
  conta como backup.

## Não fazer

- Não editar o `.env` e esquecer de recriar os serviços: `dc restart` **não** lê o `.env` de novo. Depois de
  mudar, rode `dc up -d --force-recreate api worker` (e `backup`, se mexeu no R2).
- Não trocar `APP_ENCRYPTION_KEY`: os tokens do WhatsApp e do Google ficam ilegíveis.
- Não apagar volumes (`dc down -v`): apaga o banco.
