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
3. `mkdir -p /opt/nexo` e criar `/opt/nexo/.env` (modelo abaixo), com permissão `600`. Antes, gere a
   chave do backup e crie o bucket de backup (seção "Backup e restauração").
4. No GitHub do repositório, em *Settings → Environments → production*, criar os secrets
   `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` (chave privada só de deploy) e
   `DEPLOY_KNOWN_HOSTS` (saída de `ssh-keyscan` da VPS, conferida). Marque a aprovação obrigatória
   do ambiente se quiser um clique de confirmação a cada deploy.
5. Rodar o workflow **Deploy** (abaixo). Ele copia o compose, sobe banco e Redis, aplica as migrações e sobe o resto.
6. Criar o superadmin: `dc run --rm api node --import tsx apps/api/scripts/seed-superadmin.ts`
   (usa `SUPERADMIN_EMAIL`; chega um e-mail para criar a senha). No primeiro login, o Nexo pede para
   ativar o app autenticador (seção "Segundo fator do superadmin"); sem isso, nenhuma tela de
   superadmin abre.
7. Para cada organização que usa a Ana: criar a organização no superadmin e copiar o id dela, que é o fim do endereço
   da página da organização (`/superadmin/organizacoes/<id>`),
   e criar o funil "Atendimento Ana" (etapas RA-15, padrão, card automático):
   `dc run --rm api node --import tsx apps/api/scripts/seed-ra15.ts <id da organização>`.
   Rodar de novo não duplica: o comando avisa que o funil já existe.
8. Conferir: `https://crm.iaraautomacoes.com.br/api/health` responde `{"ok":true,...}`.

### Modelo do `.env` de produção

```bash
# Banco: três senhas fortes e diferentes, em hex para caber na URL do banco (openssl rand -hex 32)
POSTGRES_PASSWORD=
NEXO_DB_PASSWORD=
NEXO_BACKUP_DB_PASSWORD=

# 32 bytes em base64 (openssl rand -base64 32). Nunca troque depois: os tokens guardados dependem dela.
APP_ENCRYPTION_KEY=
BETTER_AUTH_SECRET=
BETTER_AUTH_URL=https://crm.iaraautomacoes.com.br
SUPERADMIN_EMAIL=

# Obrigatória: sem ela a API não sobe (convite e senha nova iriam para o log).
RESEND_API_KEY=
MAIL_FROM="Nexo CRM <nao-responda@iaraautomacoes.com.br>"

EVOLUTION_BASE_URL=
EVOLUTION_GLOBAL_APIKEY=
EVOLUTION_WEBHOOK_SECRET=

# Mídia do WhatsApp no R2 (bucket privado; token só deste bucket)
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET=

# Backup: outro bucket, com outro token que só alcança ele (mesma conta R2_ACCOUNT_ID)
BACKUP_R2_ACCESS_KEY_ID=
BACKUP_R2_SECRET_ACCESS_KEY=
BACKUP_R2_BUCKET=
# Chave PÚBLICA do age (age1...). A privada nunca entra no servidor.
BACKUP_AGE_RECIPIENT=

GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
```

`DATABASE_URL` e `REDIS_URL` não entram aqui: o compose monta os dois. O compose entrega a cada
serviço só o que ele usa: a senha do Postgres fica no `postgres`, o segredo do login e a chave do
Resend só na `api`, e o `backup` não vê nenhum segredo do app.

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
  `backups/nexo-AAAA-MM-DD-0300.sql.gz.age` aparece no bucket de backup do R2. O dump sai do servidor
  já cifrado com a chave pública; só quem tem a chave privada consegue abrir. O script só apaga os
  backups com mais de 30 dias depois que o do dia chegou inteiro (dump completo, cifra terminada e
  mesmo tamanho no R2); se algo falha, o log mostra `backup falhou` e nada antigo é apagado.
- Backup na hora (antes de algo arriscado): `dc run --rm backup now`.
- O backup lê o banco com o papel `nexo_backup`: só leitura, acima do RLS (vê todas as clínicas),
  sem poder escrever nada.

### Preparar o backup (uma vez, antes da primeira instalação)

1. **Chave do backup, no seu computador** (não no servidor). No PowerShell:

   ```powershell
   winget install --id FiloSottile.age -e
   age-keygen -o nexo-backup-chave.txt
   ```

   O `age-keygen` mostra `Public key: age1...`: essa linha é a **chave pública** e vai no
   `BACKUP_AGE_RECIPIENT` do `.env`. O arquivo `nexo-backup-chave.txt` é a **chave privada**: guarde
   em dois lugares fora do servidor (gerenciador de senhas e um pendrive) e nunca no repositório, no
   servidor ou no chat. Sem ela nenhum backup abre.
   **Plano B** (sem o winget): gere dentro da imagem do backup, `dc run --rm --entrypoint age-keygen backup`,
   copie a saída inteira para um arquivo no seu computador e limpe o terminal (`clear`). Esse caminho
   deixa a chave privada passar pela tela do servidor; prefira o primeiro.
2. **Bucket só de backup** no Cloudflare R2 (ex.: `nexo-backups`), separado do bucket da mídia, e um
   token de API do R2 com permissão de leitura e escrita **só nesse bucket**. Ele vai em
   `BACKUP_R2_ACCESS_KEY_ID`, `BACKUP_R2_SECRET_ACCESS_KEY` e `BACKUP_R2_BUCKET`. Assim, quem pega o
   token da mídia não alcança os backups, e vice-versa.
3. **Banco que já existia** antes do papel `nexo_backup` (o script de criação só roda com o volume
   vazio): depois de pôr `NEXO_BACKUP_DB_PASSWORD` no `.env`, rode uma vez

   ```bash
   dc up -d postgres
   dc exec -T postgres sh /docker-entrypoint-initdb.d/02-backup-role.sh
   ```

   e confira com `dc run --rm backup now`.

### Restaurar

Sempre num banco **novo** ao lado do de produção; a troca é um passo separado e só depois de conferir.

1. Baixe o arquivo `.sql.gz.age` do bucket de backup para o seu computador (painel do Cloudflare R2)
   e decifre com a chave privada, no PowerShell:
   `age -d -i nexo-backup-chave.txt -o nexo-AAAA-MM-DD-HHMM.sql.gz nexo-AAAA-MM-DD-HHMM.sql.gz.age`.
   Mande o `.sql.gz` para o servidor (`scp nexo-AAAA-MM-DD-HHMM.sql.gz iara-vps:/opt/nexo/`) e confira
   lá que abre: `gunzip -t nexo-AAAA-MM-DD-HHMM.sql.gz`. Numa máquina com `age` e acesso ao banco,
   dá para fazer tudo de uma vez:
   `age -d -i chave.txt arquivo.sql.gz.age | gunzip | psql -v ON_ERROR_STOP=1 --single-transaction ...`.
   Apague o `.sql.gz` aberto do servidor e do computador quando terminar.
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

## Segundo fator do superadmin

O acesso de superadmin abre todas as clínicas, então ele pede, além da senha, o código de um app
autenticador no celular (Google Authenticator, Microsoft Authenticator, 1Password etc.). A sessão do
superadmin vale no máximo 24 horas; depois disso, entra de novo com senha e código. Toda alteração
que o superadmin faz dentro de uma clínica fica registrada na auditoria (`superadmin_write`) antes
de acontecer, com a rota e o id do registro, mesmo que a conexão caia no meio.

- **Ativar (primeiro login):** depois da senha, o Nexo abre "Ative a verificação em duas etapas".
  Confirme a senha, leia o QR com o app (ou digite a chave mostrada), guarde os 10 códigos reserva
  fora do celular (gerenciador de senhas), marque a caixa e digite o código do app.
- **Celular perdido ou trocado:** no login, clique em **Usar um código reserva** e digite um dos 10
  códigos. Cada código vale uma vez. Para passar o app para o celular novo, rode o comando do item
  abaixo e ative de novo no próximo login: desligar pelo navegador não existe, de propósito.
- **Perdeu o celular e os códigos reserva:** só pelo servidor, com o seu acesso SSH. Troque o e-mail
  e rode:

  ```bash
  cd /opt/nexo
  dc exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d nexo \
    -c "DELETE FROM two_factor WHERE user_id = (SELECT id FROM \"user\" WHERE email = 'seu-email@exemplo.com')" \
    -c "UPDATE \"user\" SET two_factor_enabled = false WHERE email = 'seu-email@exemplo.com'" \
    -c "DELETE FROM session WHERE user_id = (SELECT id FROM \"user\" WHERE email = 'seu-email@exemplo.com')"
  ```

  O comando desliga o segundo fator e derruba as sessões abertas. No próximo login, o Nexo pede para
  ativar o app de novo. Esse comando nunca vai para chat, ticket ou script automático.

## Assumir cala a Ana: ligar e desligar

Como funciona: [docs/integracao-n8n.md](integracao-n8n.md#assumir-conversa-nexo--n8n). Cada passo abaixo que mexe no n8n, no Postgres da Ana, na Evolution ou em número real só acontece com o ok do Matheus na hora, um de cada vez.

### Ligar

1. **Publicar o Nexo** com a entrega do Assumir (seção "Atualizar (deploy)"). A migration `0020_agent_notices` só acrescenta: cria a tabela `agent_notices` e duas colunas vazias em `agents`. Quem entrega os avisos é o worker, então confira em `dc logs worker` que ele subiu sem erro.
2. **Criar a tabela de controle no Postgres da Ana**, uma vez: rode o conteúdo de [docs/n8n/nexo-assumir-tabela.sql](n8n/nexo-assumir-tabela.sql) no banco que o workflow da Ana usa. Ele só cria a tabela `nexo_avisos_assumir` e um índice.
3. **Importar o workflow no n8n:** Workflows › Import from file › [docs/n8n/nexo-assumir-cala-ana.json](n8n/nexo-assumir-cala-ana.json). Ele chega inativo e com o nome "Nexo - Assumir cala a Ana". O fluxo da Ana não muda.
4. **Gerar o segredo no Nexo:** Superadmin › organização › Agentes › Ana › **Gerar segredo**. O valor aparece uma vez só, já no formato `Bearer nexo_wh_...`. Clique em **Copiar valor**.
5. **Colar o segredo no n8n:** no nó "Aviso do Nexo", crie uma credencial **Header Auth** com Name `Authorization` e Value igual ao valor copiado. Depois clique em **Pronto, já colei** no Nexo. No nó "Gravar no estado_lead", escolha a credencial Postgres que a Ana já usa.
6. **Ativar o workflow** no n8n e copiar a **Production URL** do nó "Aviso do Nexo" (termina em `/webhook/nexo-assumir`).
7. **Colar o endereço no Nexo:** no mesmo card do agente, campo "Endereço do webhook do n8n", **Salvar endereço** e depois **Testar ligação**. Tem que aparecer "O n8n respondeu: ligação funcionando." O teste não mexe em nenhum contato.
8. **Testar com o número de teste**, com a `WHATSAPP_TEST_ALLOWLIST` ligada:
   - do número de teste, mande uma mensagem para a clínica e espere a Ana responder;
   - no Nexo, abra a conversa e clique em **Assumir conversa**. A faixa passa de "Avisando a Ana…" para "Ana em silêncio.";
   - mande outra mensagem do número de teste: a Ana não pode responder;
   - responda pelo Nexo e confira se a Ana continua calada;
   - clique em **Devolver para a Ana** e mande outra mensagem: a Ana volta a responder.
9. **Só depois do teste**, e com decisão do Matheus, desligar o `MODO_TESTE` da Ana e importar os clientes reais.

### Desligar ou voltar atrás

Do mais leve ao mais completo:

1. **Devolva antes as conversas assumidas** que devem voltar para a Ana logo. Depois de desligar, o Nexo não renova mais o silêncio, e esses contatos voltam para a Ana sozinhos quando vencerem as 48 h do último aviso.
2. **Pausar só o n8n:** desative o workflow "Nexo - Assumir cala a Ana". O `estado_lead` não muda mais. No Nexo, a faixa passa a mostrar "O aviso não chegou à Ana. Tentando de novo." e o worker continua tentando, no máximo a cada 5 minutos, até o workflow voltar.
3. **Desligar no Nexo:** no Superadmin, apague o endereço do webhook e salve. Os avisos que estavam na fila passam a "Agente sem ligação com o n8n" e param de sair. O botão Assumir continua organizando a equipe no Nexo, mas a tela diz que a Ana não foi avisada.
4. **Voltar a versão do código** (seção "Voltar uma versão"). A versão anterior roda no banco novo: ela ignora a tabela `agent_notices` e as colunas novas.

A tabela `nexo_avisos_assumir` pode ficar no Postgres da Ana: ela não muda nada no atendimento. Apagá-la é decisão do Matheus.

**Segredo vazou:** gere outro em Superadmin › Agentes › **Gerar outro segredo** e troque o Value da credencial Header Auth no n8n. Até a troca, os avisos voltam recusados pelo n8n e o Nexo segue tentando.

## Antes de pôr clientes no ar (bloqueia o go-live)

- **R2 configurado** no `.env` (bucket da mídia e bucket de backup, cada um com o seu token), a chave
  pública do backup no `BACKUP_AGE_RECIPIENT` e um `dc run --rm backup now` terminando com
  `backup ok`. Sem isso, o serviço de backup só reinicia, não há cópia do banco fora da VPS, e as
  mídias recebidas ficam só no volume `nexo_data`, que também não tem backup.
- **Superadmin com o segundo fator ativo** e os códigos reserva guardados fora do celular.
- **Uma restauração de verdade testada**: o backup do passo acima restaurado num banco separado
  (seção "Restaurar", passos 1 a 4), conferido e depois apagado. Backup que nunca foi restaurado não
  conta como backup.

## Não fazer

- Não editar o `.env` e esquecer de recriar os serviços: `dc restart` **não** lê o `.env` de novo. Depois de
  mudar, rode `dc up -d --force-recreate api worker` (e `backup`, se mexeu no R2 ou na chave do backup).
- Não pôr a chave privada do backup no servidor nem no `.env`: lá só vai a pública (`age1...`).
- Não trocar `APP_ENCRYPTION_KEY`: os tokens do WhatsApp e do Google ficam ilegíveis.
- Não apagar volumes (`dc down -v`): apaga o banco.
