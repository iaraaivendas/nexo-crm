# Guia: ligar os serviços e colocar o Nexo CRM no ar

Para: Matheus. Escrito em 14/12/2026. Meta: validar a V1 no servidor até **quinta-feira, 17/12/2026**.

**Onde estamos hoje:**

- O CRM ainda não está em nenhum servidor, e o endereço `crm.iaraautomacoes.com.br` ainda não existe.
- O servidor atual roda a Evolution e o banco da Ana. Ele tem cerca de 630 MB de memória livre (de 3,7 GB) e não comporta o CRM.
- A proposta é **um servidor novo na Hetzner só para o CRM**. Isso **depende do seu OK**, porque tem custo mensal. Este guia trata o servidor novo como o caminho recomendado.

> **Os 3 passos que decidem o prazo de quinta** (todos são seus, e o resto depende deles):
> 1. **Aprovar e criar o servidor na Hetzner e o endereço `crm` na Cloudflare** (Passos 1 e 2). Sem isso, nada sobe.
> 2. **Resend com o domínio verificado** (Passo 3). Sem a chave da Resend, o CRM não liga em produção. A verificação do domínio pode levar horas, então comece cedo.
> 3. **Cloudflare R2 e a chave do backup** (Passos 4 e 5). O servidor exige essas chaves para subir completo, e sem backup a Be essence não pode entrar.

---

## 1. O que vai ser ligado, em que ordem e quanto tempo leva

Primeiro você cria as contas e as chaves (terça de manhã). Depois o Claude instala e liga o CRM (terça à tarde). Em seguida vêm Google, WhatsApp e a Ana (quarta). Quinta fica para preparar a Be essence e validar.

Os tempos são estimativas. "Espera" é o tempo em que algo acontece sozinho (por exemplo, um registro de DNS se espalhando pela internet).

| Passo | O quê | Quem | Seu tempo | Espera | Dia sugerido |
|---|---|---|---|---|---|
| 0 | Dar o OK do servidor novo | Você | 2 min | — | hoje ou terça cedo |
| 1 | Servidor na Hetzner | Você | 15 min | conta nova pode pedir verificação (horas) | terça cedo |
| 2 | Endereço `crm` na Cloudflare (DNS) | Você | 5 min | minutos | terça cedo |
| 3 | E-mail (Resend) | Você | 20 min | minutos a algumas horas | terça cedo |
| 4 | Armazenamento (Cloudflare R2) | Você | 20 min | — | terça |
| 5 | Chave do backup | Claude gera, você guarda | 10 min | — | terça |
| 6 a 9 | Docker, PostgreSQL, Redis, Caddy (HTTPS) | Claude | 0 | cerca de 1 h | terça |
| 10 | GitHub e primeira instalação (deploy) | Claude, com seu OK | 5 min | 30 a 60 min | terça |
| 11 | Sua conta de superadmin e o código do celular | Você | 10 min | — | terça ou quarta |
| 12 | Teste do backup e da restauração | Claude, com você | 10 min | 45 min | quarta |
| 13 | Google Agenda (Google Cloud) | Você | 30 min | minutos | quarta |
| 14 | WhatsApp (Evolution) | Claude, com seu OK na hora | 10 min | 30 a 60 min | quarta |
| 15 | Ana (n8n) | Você e Claude | 20 min | 1 h | quarta (cópia) e quinta (original) |
| — | Preparar a Be essence e validar (seção 5) | Você e Claude | 1 a 2 h | — | quinta |

**Seu tempo total:** cerca de 3 a 4 horas, espalhadas de terça a quinta. O restante é do Claude.

### O que o projeto usa de verdade

Conferido no código, no `docker-compose.prod.yml` e no `.env.example`:

| Serviço | Usado? | Onde roda | Conta sua? |
|---|---|---|---|
| Hetzner (servidor) | Sim | servidor novo | Sim |
| Cloudflare DNS | Sim (endereço `crm` e registros de verificação) | Cloudflare | Sim (já existe) |
| Cloudflare R2 | Sim (mídia do WhatsApp e backup do banco) | Cloudflare | Sim |
| Resend | Sim (convites e senha por e-mail) | Resend | Sim |
| Docker e Docker Compose | Sim | dentro do servidor novo | Não |
| PostgreSQL 16 | Sim (banco do CRM) | dentro do servidor novo | Não |
| Redis 7.4 | **Sim** (filas e tempo real) | dentro do servidor novo | Não |
| Caddy (HTTPS) | Sim (cadeado e porta de entrada) | dentro do servidor novo | Não |
| GitHub (Actions e ghcr.io) | Sim (instala versões novas) | GitHub | Já autenticado |
| Google Cloud (OAuth da Agenda) | Sim, opcional para ligar | Google | Sim |
| Evolution API | Sim (WhatsApp) | servidor atual (o mesmo da Ana) | Já existe |
| n8n da Ana | Sim (a Ana avisa o CRM) | servidor atual | Já existe |

O que você citou ou poderia imaginar, mas **não entra**, está no fim da seção 3, em "Citados, mas fora do projeto".

---

## 2. Quem faz o quê

| Você (Matheus) | Claude |
|---|---|
| Dar o OK do servidor novo e dos custos | Instalar o Docker e preparar o servidor |
| Criar as contas e pagar (Hetzner, R2, Resend) | Gerar no próprio servidor as senhas internas (banco, login, webhook), sem elas aparecerem na tela |
| Criar os registros de DNS na Cloudflare | Ligar PostgreSQL, Redis, Caddy, API, telas e backup |
| Colar as chaves dos painéis **direto no servidor** (seção 4) | Cadastrar o acesso do GitHub ao servidor e rodar o deploy |
| Guardar a chave privada do backup em dois lugares | Testar o backup e a restauração |
| Criar a sua senha de superadmin e ativar o código no celular | Configurar o webhook da Evolution, **só com o seu OK na hora** |
| Configurar o Google Cloud (cliques guiados abaixo) | Montar o nó da Ana no n8n (primeiro numa cópia) |
| Dar o OK na hora para mexer na Evolution e no workflow da Ana | Rodar os testes (saúde, fumaça) e conferir os logs |
| Gerar a chave do agente "Ana" no CRM e colar no n8n | Atualizar `docs/operacao.md` e o diário com o que ficou |
| Mandar mensagens de teste do seu celular | Avisar o que falta e o que deu errado, com o plano B |
| Decidir os itens marcados "a definir" (seção 6) | |

**Regra das senhas, sem exceção:** chave, senha e token vão só para o arquivo de produção no servidor (`/opt/nexo/.env`). Nunca vão para o chat, e-mail, WhatsApp, print ou repositório. No chat, diga só o nome da linha que você preencheu, por exemplo "colei RESEND_API_KEY".

---

## 3. Passo a passo por serviço

### Passo 0: o seu OK

**Para que serve:** liberar o custo mensal do servidor novo e as decisões que só você toma.

**O que fazer:**

1. Responda ao Claude "OK, servidor novo na Hetzner". O preço aparece na tela da Hetzner antes de você confirmar a compra.
2. Diga qual versão do CRM vai para o teste de quinta (*a definir; decide você*):
   - a `v1` que já está no GitHub;
   - ou a versão com o visual novo (estilo Pipefy), que ainda está só no computador e precisa ser enviada ao GitHub. O envio ao GitHub só acontece com o seu pedido.

**Como saber que deu certo:** o Claude confirma no chat e segue para o Passo 1 com você.

**Plano B:** se preferir não ter servidor novo, veja o Plano B do Passo 1.

---

### Passo 1: servidor na Hetzner

**Para que serve:** é o computador alugado, ligado 24 horas, onde o CRM vai morar (telas, API, banco e filas).

**O que fazer:**

1. Entre em https://console.hetzner.com.
   - Se a I.Ara já tem conta na Hetzner, use a mesma.
   - Se não tem, crie em https://accounts.hetzner.com/signUp. Conta nova pode pedir verificação de identidade, e isso às vezes leva horas. Comece cedo.
2. Abra o projeto da I.Ara, ou crie um em **+ New project** com o nome `Nexo CRM`.
3. Abra a sua chave pública de acesso:
   - Arquivo `C:\Users\Matheus\.ssh\iara_vps_root.pub`: clique com o botão direito, **Abrir com**, **Bloco de Notas**.
   - Esse arquivo é a metade pública da chave e pode ser mostrado. A metade secreta nunca sai do seu computador.
   - Se preferir, peça ao Claude para abrir.
4. Clique em **Add Server** (ou **Criar servidor**) e preencha:
   - **Location:** a mesma do servidor atual (*a definir: o Claude confirma qual é antes; você aprova*).
   - **Image:** `Ubuntu 24.04`.
   - **Type:** aba **Shared vCPU**, **x86**, plano **CPX32** (4 vCPU, 8 GB de memória, 160 GB de disco).
     - O CPX32 é o sucessor do CPX31 que a SPEC sugeriu.
     - Mais barato, com a mesma memória: **CX33** (80 GB de disco).
     - Se os nomes estiverem diferentes, escolha um com 4 vCPU e 8 GB.
   - **Networking:** deixe **Public IPv4** e **Public IPv6** ligados.
   - **SSH keys:** clique em **Add SSH key**, cole todo o texto do arquivo do item 3, dê o nome `matheus-pc` e clique em **Add SSH key**. Deixe essa chave marcada.
   - **Volumes, Firewalls, Backups, Placement groups, Labels, Cloud config:** deixe como está.
   - **Name:** `nexo-crm`.
   - Clique em **Create & Buy now**.
5. Na lista de servidores, copie o **IPv4** do `nexo-crm` e use-o em dois lugares:
   - no Passo 2 (Cloudflare);
   - no arquivo que o Claude vai abrir no seu Bloco de Notas, dentro da sua pasta de credenciais (mesmo modelo do servidor atual). Salve e feche.
   - **Não mande o IP no chat.**

**Como saber que deu certo:** o servidor aparece com a bolinha verde (**Running**). O Claude avisa no chat que conseguiu entrar nele.

**Plano B:**

- **Conta nova travada na verificação:** use outra conta Hetzner da empresa, se houver, ou espere a liberação. O teste de quinta aperta, mas o resto deste guia (Passos 3, 4, 5 e 13) pode andar enquanto isso.
- **Último recurso (*a definir; decide você*):** aumentar o servidor atual, se ele também for da Hetzner (opção **Rescale**). Esse caminho:
  - tira a Ana do ar por alguns minutos;
  - junta CRM e Ana na mesma máquina, contra a decisão da SPEC (servidor dedicado ao produto).

---

### Passo 2: endereço `crm` na Cloudflare (DNS)

**Para que serve:** faz `crm.iaraautomacoes.com.br` apontar para o servidor novo.

**O que fazer:**

1. Entre em https://dash.cloudflare.com e clique no domínio `iaraautomacoes.com.br`.
2. No menu da esquerda: **DNS**, depois **Records**.
3. Clique em **+ Add record** e preencha:
   - **Type:** `A`
   - **Name:** `crm`
   - **IPv4 address:** o IPv4 do servidor novo (painel da Hetzner, Passo 1)
   - **Proxy status:** clique na nuvem laranja até ela ficar **cinza** ("DNS only")
   - **TTL:** `Auto`
4. Clique em **Save**.

**Por que a nuvem cinza:** o próprio CRM emite o cadeado (HTTPS). Com a nuvem laranja, a Cloudflare fica no meio e o certificado não sai.

**Como saber que deu certo:**

- Abra https://dnschecker.org/#A/crm.iaraautomacoes.com.br. Em poucos minutos, a maioria dos países mostra o mesmo IP do painel da Hetzner.
- O Claude também confere.

**Plano B:**

- **O domínio não aparece na sua Cloudflare:** o DNS dele está em outro lugar (por exemplo, no Registro.br). Avise o Claude para adaptar o passo.
- **Nuvem laranja por engano:** volte para cinza.
- *A definir; decide você:* se você tiver um token da Cloudflare com permissão de DNS guardado na sua pasta de credenciais, o Claude pode criar este registro e os dos Passos 3 e 13 por você.

---

### Passo 3: e-mail (Resend)

**Para que serve:** envia os e-mails do CRM (convite para a equipe, criar e redefinir senha). **Sem esta chave, o CRM não liga em produção.**

**O que fazer:**

1. Crie a conta em https://resend.com/signup, ou entre, se já tiver.
2. Em https://resend.com/domains, clique em **Add domain** e preencha:
   - **Domain:** `iaraautomacoes.com.br`
   - **Region:** **São Paulo (sa-east-1)**, se aparecer; senão, deixe a padrão.
   - Clique em **Add**.
3. A Resend mostra 3 ou 4 registros (DKIM, SPF, MX e DMARC opcional). Para cada um:
   - vá na Cloudflare: **DNS**, **Records**, **+ Add record**;
   - copie exatamente **Type**, **Name**, **Content** e, no MX, a **Priority**;
   - clique em **Save**.

   Observações:
   - Se a Resend oferecer configurar sozinha na Cloudflare (botão de configuração automática), pode usar.
   - Esses registros ficam em `send.` e `resend._domainkey`. Eles **não mexem** em nenhum e-mail que vocês já usem no domínio.
   - Se já existir um registro `_dmarc`, não crie outro. Avise o Claude.
4. Volte à Resend e clique em **Verify DNS records**.
5. Em https://resend.com/api-keys, clique em **Create API key** e preencha:
   - **Name:** `nexo-producao`
   - **Permission:** **Sending access**
   - **Domain:** `iaraautomacoes.com.br`
   - Clique em **Add**.
6. A chave começa com `re_` e **aparece uma vez só**. Cole direto no servidor, na linha `RESEND_API_KEY=` (veja a seção 4.1).

O remetente `nao-responda@iaraautomacoes.com.br` não precisa existir como caixa de e-mail.

**Como saber que deu certo:**

- Em https://resend.com/domains, o domínio aparece como **Verified**, em verde.
- Depois do deploy, o e-mail de criar senha do superadmin chega (Passo 11).

**Plano B:**

- **A verificação demora** (DNS às vezes leva horas): o Claude liga o CRM provisoriamente com o remetente de teste da Resend.
  - Esse remetente só entrega para o e-mail dono da conta Resend. Basta para você criar a sua senha de superadmin; os convites da equipe esperam a verificação.
  - Para isso, o e-mail de superadmin precisa ser o mesmo da conta Resend.
- **Perdeu a chave antes de colar:** apague-a em https://resend.com/api-keys e crie outra.

---

### Passo 4: armazenamento (Cloudflare R2)

**Para que serve:** guarda fora do servidor:

- fotos, áudios e documentos do WhatsApp;
- a cópia diária do banco.

São dois "baldes" (buckets) separados, cada um com a sua chave. Assim, quem pegar a chave da mídia não alcança os backups. Sem R2, a mídia fica só no disco do servidor e não existe cópia do banco fora dele. Isso **bloqueia a entrada da Be essence** (`docs/operacao.md`).

**O que fazer:**

1. Entre em https://dash.cloudflare.com. No menu da esquerda, clique em **R2 Object Storage** (às vezes dentro de **Storage & Databases**).
2. Na primeira vez, a Cloudflare pede para ativar o R2 com um cartão. Tem faixa gratuita e cobra só o que passar dela. Confirme.
3. Clique em **Create bucket** e preencha:
   - **Bucket name:** `nexo-midia` (sugestão; *a definir*, pode ser outro)
   - **Location:** `Automatic`
   - Clique em **Create bucket**.
   - **Não ligue** acesso público (**Public access** ou **r2.dev**). O CRM entrega a mídia com link temporário.
4. Repita o item 3 com o nome `nexo-backups`.
5. Volte à página inicial do R2 (**Overview**). No quadro **Account Details**, copie o **Account ID** e cole no servidor, linha `R2_ACCOUNT_ID=`.
6. No mesmo quadro, em **API Tokens**, clique em **Manage** e depois em **Create Account API token** (ou **Create User API token**, se só essa aparecer). Preencha:
   - **Token name:** `nexo-midia`
   - **Permissions:** **Object Read & Write**
   - **Specify bucket(s):** **Apply to specific buckets only**, e escolha `nexo-midia`
   - **TTL:** **Forever**
   - Clique em **Create Account API Token**.
7. A tela mostra **Access Key ID** e **Secret Access Key** **uma vez só**. Cole no servidor:
   - `R2_ACCESS_KEY_ID=` (o Access Key ID)
   - `R2_SECRET_ACCESS_KEY=` (o Secret Access Key)
   - `R2_BUCKET=nexo-midia`

   O "Token value" e o endereço mostrado na mesma tela não são usados.
8. Repita os itens 6 e 7 para o backup e cole em `BACKUP_R2_ACCESS_KEY_ID=`, `BACKUP_R2_SECRET_ACCESS_KEY=` e `BACKUP_R2_BUCKET=nexo-backups`:
   - **Token name:** `nexo-backups`
   - **Bucket:** só o `nexo-backups`

**Como saber que deu certo:**

- Os dois buckets aparecem na lista do R2.
- Depois do Passo 12, aparece o arquivo `backups/nexo-AAAA-MM-DD-HHMM.sql.gz.age` dentro do `nexo-backups`.

**Plano B:**

- **A ativação do R2 travou** (cartão recusado, por exemplo): o Claude liga o CRM para o seu teste de quinta com a mídia no disco do servidor e o backup ainda desligado.
  - Isso serve **só para você testar com o seu número**.
  - A Be essence não entra antes de o R2 e o backup funcionarem.
- **Perdeu uma chave antes de colar:** em **Manage**, apague o token e crie outro igual.

---

### Passo 5: chave do backup

**Para que serve:** tranca a cópia do banco antes de ela sair do servidor. A chave tem duas metades:

- **pública:** vai para o servidor e só tranca;
- **privada:** fica com você e é a única que abre.

Quem roubar o bucket ou o servidor não consegue ler os backups. **Sem a chave privada, nenhum backup abre, nem para nós.**

**O que fazer:**

1. Peça ao Claude: "gera a chave do backup do Nexo". O Claude:
   - instala no seu computador o programa `age`, que é o cadeado;
   - cria o arquivo `nexo-backup-chave.txt` na sua pasta de credenciais (`C:\Users\Matheus\.credenciais\`).

   A metade privada vai direto para o arquivo e não aparece no chat. O Claude só usa a linha pública (começa com `age1`) e a coloca no servidor (`BACKUP_AGE_RECIPIENT`).
2. Guarde uma cópia desse arquivo em **dois lugares fora do servidor**:
   - no seu gerenciador de senhas (como anexo ou nota segura);
   - num pendrive.
3. Nunca mande esse arquivo por chat, e-mail ou WhatsApp, e nunca o coloque no servidor.

**Como saber que deu certo:** o arquivo existe nos dois lugares, e no Passo 12 o backup abre com ele.

**Plano B:** se quiser fazer você mesmo, abra o **Windows PowerShell** (menu Iniciar, digite "PowerShell", Enter) e rode dois comandos:

- `winget install --id FiloSottile.age -e` instala o programa.
- `age-keygen -o nexo-backup-chave.txt` cria a chave na pasta em que o PowerShell abriu.

A linha "Public key: age1..." pode ir no chat, porque é pública. O arquivo não pode.

---

### Passo 6: Docker e Docker Compose

**Para que serve:**

- O Docker empacota cada parte do CRM numa "caixa" (contêiner) que roda igual em qualquer servidor.
- O Docker Compose é a lista do que sobe junto: telas, API, worker, banco, Redis e backup.

**O que fazer:** nada da sua parte.

- O Claude instala o Docker e o Compose no servidor novo e cria a pasta `/opt/nexo`.
- O Docker Desktop do seu computador serve só para desenvolver. Não é usado em produção.

**Como saber que deu certo:** o Claude mostra os 6 serviços (`web`, `api`, `worker`, `postgres`, `redis`, `backup`) ligados.

**Plano B:** se a instalação der errado, o Claude desfaz e instala de novo. Ainda não há dado de cliente no servidor novo.

---

### Passo 7: PostgreSQL (banco de dados)

**Para que serve:** guarda contatos, conversas, funis, agenda e usuários.

**O que fazer:** nada da sua parte.

- Não há conta externa (o Supabase foi descartado em 02/12).
- O banco roda dentro do servidor novo e **não fica aberto para a internet**.
- Ele é **separado do banco da Ana**, que continua no servidor atual sem ser tocado.
- Na primeira subida, o Claude cria três acessos, com senhas geradas no próprio servidor:
  - um de administração;
  - um para o CRM, sem superpoderes, para o isolamento entre empresas valer;
  - um só de leitura para o backup.
- O Claude aplica as migrações (a estrutura das tabelas).

**Como saber que deu certo:** https://crm.iaraautomacoes.com.br/api/health responde `{"ok":true,...}`.

**Plano B:** se a primeira subida falhar, o Claude apaga o banco ainda vazio e sobe de novo. Depois que houver clientes, isso **nunca** se faz: o caminho passa a ser restaurar o backup (`docs/operacao.md`).

---

### Passo 8: Redis (filas e tempo real)

**Para que serve:** é usado, sim, e tem dois papéis:

- **Fila de tarefas:** toda mensagem do WhatsApp, evento da Ana, download de mídia e sincronização com o Google entra numa fila e é processada em ordem, sem se perder se algo estiver lento.
- **Tempo real:** é por ele que a tela de todos atualiza sozinha, sem recarregar.

**O que fazer:** nada da sua parte.

- Não há conta externa (nada de Redis gerenciado).
- O Redis roda dentro do servidor novo, grava em disco, nunca descarta tarefas e não fica aberto para a internet.

**Como saber que deu certo:**

- Uma mensagem nova aparece na caixa sem recarregar a página.
- A tela **Superadmin › Saúde** mostra as filas sem acúmulo.

**Plano B:** o Claude reinicia o serviço. As tarefas ficam gravadas e continuam de onde pararam.

---

### Passo 9: Caddy (HTTPS, o cadeado)

**Para que serve:** é a porta de entrada do CRM. Ele:

- mostra as telas;
- repassa os pedidos para a API;
- põe o cadeado (HTTPS) sozinho, com certificado gratuito renovado automaticamente.

**O que fazer:** nada além da nuvem cinza do Passo 2. Não há conta. O Claude confere se as portas 80 e 443 do servidor estão livres.

**Como saber que deu certo:** https://crm.iaraautomacoes.com.br abre com o cadeado no navegador.

**Plano B:**

- **Sem cadeado:** quase sempre é a nuvem laranja ou o DNS ainda se espalhando. Confira o Passo 2 e espere alguns minutos.
- **Muitas tentativas seguidas:** quem emite o certificado pede uma pausa (até cerca de 1 hora).

---

### Passo 10: GitHub (instalar versões novas)

**Para que serve:** o GitHub guarda o código e tem um botão **Deploy**. Esse botão monta a versão nova, instala no servidor e atualiza o banco, sem ninguém digitar comando.

**O que fazer:**

1. Confirme a versão escolhida no Passo 0.
2. Dê o OK para o Claude cadastrar o acesso do GitHub ao servidor. O Claude:
   - cria no servidor uma chave só para instalação;
   - cadastra 5 segredos no repositório, direto do servidor para o GitHub, sem passar pelo chat: `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` e `DEPLOY_KNOWN_HOSTS`;
   - roda o Deploy.
3. Opcional (*a definir; decide você*): exigir um clique seu de aprovação a cada instalação. O caminho é **Settings**, **Environments**, **production**, **Required reviewers**, se o plano da conta GitHub permitir.

**Como saber que deu certo:** em https://github.com/iaraaivendas/nexo-crm/actions/workflows/deploy.yml, a última execução aparece com o sinal verde, inclusive a etapa "Saúde".

**Plano B:**

- **O plano da conta GitHub não oferece "Environments" em repositório privado:** os mesmos segredos vão em **Settings**, **Secrets and variables**, **Actions**.
- **O GitHub Actions falhar:** o Claude instala a versão à mão no servidor (`docs/operacao.md`, "Plano B").

---

### Passo 11: sua conta de superadmin e o código do celular

**Para que serve:** é a sua conta de dono da plataforma, que cria as empresas-clientes. Como ela abre todas as empresas, pede senha **e** um código do celular.

**O que fazer:**

1. Instale no celular um app autenticador: **Google Authenticator** ou **Microsoft Authenticator**.
2. Diga ao Claude qual e-mail será o do superadmin. E-mail não é senha e pode ir no chat. Se preferir, cole na linha `SUPERADMIN_EMAIL=`.
3. O Claude cria o superadmin. Chega um e-mail de **redefinir senha**. Clique no link e crie a sua senha (forte, guardada no gerenciador de senhas).
4. Entre em https://crm.iaraautomacoes.com.br. Aparece **"Ative a verificação em duas etapas"**. Então:
   1. confirme a senha;
   2. leia o QR com o app do celular;
   3. guarde os **10 códigos reserva** fora do celular (no gerenciador de senhas);
   4. marque a caixa de confirmação;
   5. digite o código de 6 dígitos do app.

**Como saber que deu certo:** as telas **Superadmin › Organizações** e **Superadmin › Saúde** abrem.

**Plano B:**

- **O e-mail não chegou:** olhe o spam e o registro de envios em https://resend.com/emails.
- **Celular perdido:** no login, clique em **Usar um código reserva**.
- **Perdeu celular e códigos:** só pelo servidor (`docs/operacao.md`, "Segundo fator do superadmin"), com você junto.

---

### Passo 12: teste do backup e da restauração

**Para que serve:** provar que a cópia do banco existe e abre. Backup que nunca foi restaurado não conta como backup. **Este passo bloqueia a entrada da Be essence.**

**O que fazer:**

1. O Claude faz um backup na hora. O log precisa dizer `backup ok`.
2. Confira com os seus olhos: na Cloudflare, abra **R2 Object Storage**, o bucket **`nexo-backups`** e a pasta **`backups`**. O arquivo de hoje deve estar lá.
3. Se o Claude pedir, clique no arquivo, depois em **Download**, e salve em Downloads. O arquivo está trancado e só abre com a sua chave.
4. Autorize o Claude a usar o arquivo da chave privada no seu computador para abrir a cópia. O programa usa a chave sem que o conteúdo dela apareça no chat.
5. O Claude restaura a cópia num banco separado, confere os números com o banco de produção e apaga a cópia de teste.

**Como saber que deu certo:** o Claude mostra que o banco restaurado tem as mesmas organizações do banco de produção.

**Plano B:** se o log mostrar `backup falhou`:

1. A mensagem diz o motivo (token ou nome de bucket errado, por exemplo).
2. Você corrige a linha no arquivo de produção (seção 4.1).
3. O Claude recria o serviço de backup e testa de novo.

---

### Passo 13: Google Agenda (Google Cloud)

**Para que serve:** deixa cada pessoa ligar a própria Agenda Google ao CRM:

- agendamentos do CRM viram eventos no Google;
- compromissos do Google aparecem como "ocupado" na agenda do CRM.

**Não bloqueia ligar o CRM:** sem estas chaves, a agenda do CRM funciona sozinha, e o Google entra depois (SPEC, F7).

**O que fazer** (cerca de 30 min, logado na conta Google da I.Ara; a tela pode estar em português ou em inglês):

1. Em https://console.cloud.google.com/projectcreate:
   - **Nome do projeto:** `Nexo CRM`
   - Clique em **Criar**.
2. Em https://console.cloud.google.com/apis/library/calendar-json.googleapis.com, confira se o projeto `Nexo CRM` está escolhido no topo e clique em **Ativar** (**Enable**).
3. Em https://console.cloud.google.com/auth/overview, clique em **Primeiros passos** (**Get started**) e preencha:
   - **Nome do app:** `Nexo CRM`
   - **E-mail de suporte:** o seu
   - **Público-alvo:** **Externo** (**External**)
   - **Informações de contato:** o seu e-mail
   - Aceite a política e clique em **Criar**.
4. No menu da esquerda, abra **Acesso a dados** (**Data access**) e clique em **Adicionar ou remover escopos**. Marque os dois abaixo (ou cole-os no campo de adicionar manualmente), clique em **Atualizar** e depois em **Salvar**:
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/calendar.calendarlist.readonly`
5. Abra **Branding** (**Informações da marca**), vá em **Domínios autorizados**, clique em **+ Adicionar domínio**, escreva `iaraautomacoes.com.br` e clique em **Salvar**.
6. Confirme que o domínio é seu no Search Console:
   1. Abra https://search.google.com/search-console/welcome.
   2. Escolha **Domínio**, escreva `iaraautomacoes.com.br` e clique em **Continuar**.
   3. Copie o registro TXT (`google-site-verification=...`).
   4. Na Cloudflare: **DNS**, **Records**, **+ Add record**, com **Type** `TXT`, **Name** `@` e **Content** = o que você copiou. Clique em **Save**.
   5. Volte ao Search Console e clique em **Verificar**.

   Se o Google oferecer verificar pela Cloudflare automaticamente, pode usar.
7. De volta ao Google Cloud, abra **Público-alvo** (**Audience**), clique em **Publicar app** e depois em **Confirmar**. O status deve ficar **Em produção**. Aceite o aviso de que o app não é verificado; isso é esperado na v1.
8. Abra **Clientes** (**Clients**), clique em **+ Criar cliente** e preencha:
   - **Tipo de aplicativo:** **Aplicativo da Web**
   - **Nome:** `Nexo CRM produção`
   - Em **URIs de redirecionamento autorizados**, clique em **+ Adicionar URI** e cole exatamente `https://crm.iaraautomacoes.com.br/api/org/google/callback`.
   - Clique em **Criar**.
9. A janela mostra o **ID do cliente** e a **Chave secreta do cliente**. O Google mostra a chave secreta **uma vez só**. Cole os dois direto no servidor, em `GOOGLE_CLIENT_ID=` e `GOOGLE_CLIENT_SECRET=`. Avise o Claude para ele recriar a API e o worker.

**O que a equipe vai ver:**

- Ao conectar, o Google mostra **"O Google não verificou este app"**. A pessoa clica em **Avançado** e depois em **Acessar Nexo CRM**.
- O limite é de 100 pessoas no total. A verificação do app, que tira esse aviso, fica para a v1.1.
- Avise o Lucas antes.

**Como saber que deu certo:**

1. No CRM, abra **Configurações › Minha conta**, clique em **Conectar Google Calendar** e passe pelo aviso. A tela volta mostrando "conectado".
2. Crie um agendamento de teste. Ele aparece no Google em até 30 segundos.

**Plano B:**

- **O Google pedir algo inesperado:** valide a V1 sem o Google e ligue depois.
- **A tela diz que o Google não está configurado:** faltam as duas linhas no servidor.
- **Perdeu a chave secreta:** crie outra no mesmo cliente, em **Clientes**, ou um cliente novo.

---

### Passo 14: WhatsApp (Evolution API)

**Para que serve:** a Evolution é a ponte com o WhatsApp. Ela já roda no servidor atual e é a mesma que a Ana usa. O CRM recebe as mensagens por um "aviso automático" (webhook) da Evolution e envia pela Evolution.

**O que fazer:**

1. **Dê o OK na hora** para mexer na Evolution de produção.
   - O serviço reinicia rapidamente, e a sessão do WhatsApp não cai.
   - A Ana fica parada por instantes, então escolha um horário calmo.
2. Se a instância de teste `nexo-dev` ainda não estiver pareada, leia o QR com o seu WhatsApp quando o Claude pedir: no WhatsApp, abra **Configurações**, **Aparelhos conectados** e **Conectar aparelho**. Dá para desconectar a qualquer hora.
3. Mande uma mensagem de teste do seu celular quando o Claude pedir.
4. Chave mestra da Evolution (`EVOLUTION_GLOBAL_APIKEY`), *a definir; decide você*:
   - **(a) Recomendado:** autorizar o Claude a copiá-la do servidor atual para o novo, sem exibir. Assim você não precisa procurar a chave.
   - **(b)** Você mesmo copia e cola no servidor novo.

**O que o Claude faz, nesta ordem:**

1. Testa primeiro com a `nexo-dev`. Ainda não está confirmado na documentação da Evolution se o aviso para o CRM (webhook global) funciona junto com o aviso que a Ana já usa.
2. Liga o webhook global apontando para o CRM, com um segredo gerado no servidor e os eventos listados na SPEC, e reinicia o serviço.
3. Confere que a Ana continua respondendo e que os eventos chegam ao CRM.
4. Vincula a instância `be-essence` no CRM no modo "vincular". Esse modo só lê a instância e nunca troca o webhook da Ana.

**Como saber que deu certo:**

- Uma mensagem do seu celular para o `nexo-dev` aparece na caixa do CRM em até 3 segundos.
- A tela **Saúde** mostra os eventos sem erro.
- A Ana segue respondendo normalmente na Be essence.

**Plano B:**

- O Claude desliga o webhook global e reinicia, e a Evolution volta a ser como era.
- Se o webhook global não puder funcionar junto com o da Ana, a SPEC prevê outros caminhos sem mexer no webhook dela: receber pela fila ou pelo canal em tempo real da própria Evolution, ou um aviso por instância com repasse ao n8n. A escolha é *a definir com você*, se acontecer.

---

### Passo 15: Ana (n8n)

**Para que serve:** faz a Ana avisar o CRM toda vez que muda a etapa de um lead, e o CRM move o card sozinho. A Ana continua igual. Se o CRM cair, ela não para. O guia técnico completo está em `docs/integracao-n8n.md`.

**O que fazer:**

1. Dê o OK para mexer no workflow da Ana: primeiro numa **cópia** de teste e depois no original, com você junto.
2. Gere a chave do agente no CRM:
   1. Abra **Superadmin › Organizações** e escolha a organização.
   2. Em **Agentes**, crie o agente "Ana" (funil "Atendimento Ana").
   3. Clique em **Gerar chave**.
3. A chave começa com `nexo_` e **aparece uma vez só**. Cole direto no nó do n8n, no valor do cabeçalho `Authorization`, logo depois de `Bearer ` (com o espaço). Não mande no chat.
4. Mande uma mensagem de teste do seu celular quando o Claude pedir.

**O que o Claude faz:**

- Duplica o workflow como "Ana — cópia Nexo (teste)", aponta a cópia para a `nexo-dev` e adiciona o nó que avisa o CRM. O nó espera no máximo 5 segundos e segue mesmo se o CRM falhar.
- Depois do teste, repete no original com a chave da Be essence.
- Carga inicial dos leads dos últimos 60 dias, *a definir; o Claude propõe e você aprova*: uma leitura única do banco da Ana com usuário só de leitura, ou um reenvio pelo n8n.

**Como saber que deu certo:**

- A execução no n8n mostra `{"received": true, ...}`.
- O card aparece ou anda no funil "Atendimento Ana" em até 10 segundos.

**Plano B:** desligue só o nó novo (botão de liga/desliga do nó). A Ana volta exatamente ao que era.

---

### Citados, mas fora do projeto

| Item | Situação |
|---|---|
| **Chaves de IA** (OpenAI, Anthropic, Gemini) | **Não usadas.** O CRM não chama nenhuma IA na v1, e não há chave de IA no `.env`. A IA da Ana roda no n8n com as chaves que já estão lá, e nada muda nelas. |
| **Redis ou PostgreSQL "na nuvem"** (Upstash, Supabase, Neon) | Não usados. Os dois rodam dentro do servidor novo (Passos 7 e 8). O Supabase foi descartado em 02/12. |
| **Cloudflare além de DNS e R2** (nuvem laranja/proxy, Tunnel, Workers, Pages) | Não usados em produção. O Tunnel serve só para testes no computador. |
| **E-mail além da Resend** (Gmail, SMTP, caixa de entrada) | Não usado. Só a Resend envia. |
| **Docker Desktop** | Só para desenvolver no computador. Fora da produção. |
| **Pagamento** (Stripe, Asaas), **aviso no celular com o app fechado** (Web Push), **monitoramento externo** (ex.: Sentry) | Fora da v1. A saúde do sistema fica na tela **Saúde** do próprio CRM. |

---

## 4. Variáveis do arquivo de produção (`.env`)

### 4.1 Como colar um valor no servidor

**Regra:** você cola os valores **direto no servidor**, no arquivo `/opt/nexo/.env`. **Nunca** no chat, e-mail, WhatsApp, print ou repositório. Quando uma chave aparece "uma vez só" (Resend, R2, Google), cole na hora. Se não der, guarde no gerenciador de senhas até colar.

O Claude deixa o arquivo pronto, com as linhas que são suas vazias (por exemplo, `RESEND_API_KEY=`).

**Caminho A (recomendado):**

1. Abra o **Windows PowerShell** (menu Iniciar, digite "PowerShell", Enter). É a janela de comandos do Windows; aqui ela serve só para abrir o arquivo no servidor.
2. Digite o atalho que o Claude te passar (por exemplo, `ssh nexo`) e aperte Enter. Ele entra no servidor novo com a sua chave, sem pedir senha.
3. Digite `nano /opt/nexo/.env` e aperte Enter. Isso abre o arquivo num editor simples.
4. Com as setas do teclado, vá até a linha (por exemplo, `RESEND_API_KEY=`) e aperte **End** para ir ao fim dela.
5. Cole com o **botão direito do mouse**. Não deixe espaço antes nem depois.
6. Para salvar, aperte **Ctrl+O** e depois **Enter**. Para sair, aperte **Ctrl+X**. Feche a janela.
7. No chat, diga só o nome da linha: "colei RESEND_API_KEY". O Claude confere que a linha foi preenchida sem mostrar o valor e recria os serviços. Só reiniciar não lê o arquivo de novo.

**Caminho B (sem a janela de comandos):**

1. O Claude cria um arquivo modelo na sua pasta de credenciais (fora de qualquer repositório).
2. Você abre esse arquivo no **Bloco de Notas**, cola os valores, salva e fecha.
3. O Claude envia o arquivo para o servidor sem abri-lo e confere só se cada linha está preenchida.
4. Depois de conferido, a cópia do seu computador é apagada, salvo decisão sua em contrário (veja a seção 6).

### 4.2 O que você preenche

| Linha no `.env` | O que é | Onde conseguir | Passo |
|---|---|---|---|
| `SUPERADMIN_EMAIL` | E-mail da sua conta de superadmin | Você escolhe. Não é secreto e pode ser dito ao Claude. | 11 |
| `RESEND_API_KEY` | Chave de envio de e-mail (`re_...`) | https://resend.com/api-keys, **Create API key** | 3 |
| `R2_ACCOUNT_ID` | Identificação da conta Cloudflare | R2, **Overview**, quadro **Account Details**, **Account ID** | 4 |
| `R2_ACCESS_KEY_ID` | Chave do bucket de mídia (parte 1) | Token `nexo-midia`, **Access Key ID** | 4 |
| `R2_SECRET_ACCESS_KEY` | Chave do bucket de mídia (parte 2) | Token `nexo-midia`, **Secret Access Key** | 4 |
| `R2_BUCKET` | Nome do bucket de mídia | O nome que você criou (sugestão `nexo-midia`) | 4 |
| `BACKUP_R2_ACCESS_KEY_ID` | Chave do bucket de backup (parte 1) | Token `nexo-backups`, **Access Key ID** | 4 |
| `BACKUP_R2_SECRET_ACCESS_KEY` | Chave do bucket de backup (parte 2) | Token `nexo-backups`, **Secret Access Key** | 4 |
| `BACKUP_R2_BUCKET` | Nome do bucket de backup | O nome que você criou (sugestão `nexo-backups`) | 4 |
| `GOOGLE_CLIENT_ID` | Identificação do app no Google | Google Cloud, **Clientes**, **ID do cliente** | 13 |
| `GOOGLE_CLIENT_SECRET` | Chave do app no Google | Google Cloud, **Clientes** (mostrada uma vez) | 13 |
| `EVOLUTION_GLOBAL_APIKEY` | Chave mestra da Evolution | *A definir; decide você:* o Claude copia do servidor atual sem exibir, ou você cola | 14 |

### 4.3 O que o Claude preenche (nada a fazer da sua parte)

**Gerados no próprio servidor, sem aparecer na tela:**

| Linha | O que é |
|---|---|
| `POSTGRES_PASSWORD` | Senha de administração do banco |
| `NEXO_DB_PASSWORD` | Senha do CRM no banco |
| `NEXO_BACKUP_DB_PASSWORD` | Senha só de leitura do backup |
| `APP_ENCRYPTION_KEY` | Tranca os tokens do WhatsApp e do Google guardados no banco. **Nunca pode ser trocada depois.** |
| `BETTER_AUTH_SECRET` | Protege o login |
| `EVOLUTION_WEBHOOK_SECRET` | Segredo no endereço que a Evolution usa para avisar o CRM |

`POSTGRES_PASSWORD` e `NEXO_DB_PASSWORD` estão no modelo de `docs/operacao.md`, não no `.env.example`.

**Valores fixos, que não são segredo:**

| Linha | Valor |
|---|---|
| `BETTER_AUTH_URL` | `https://crm.iaraautomacoes.com.br` |
| `MAIL_FROM` | `"Nexo CRM <nao-responda@iaraautomacoes.com.br>"` |
| `EVOLUTION_BASE_URL` | Endereço da Evolution atual (o mesmo que o n8n usa) |
| `BACKUP_AGE_RECIPIENT` | Metade pública da chave do backup (Passo 5) |

**Opcionais, já com o valor padrão certo:**

- `GOOGLE_REDIRECT_URI`: o padrão é `https://crm.iaraautomacoes.com.br/api/org/google/callback`.
- `NEXO_HOST`: o padrão é `crm.iaraautomacoes.com.br`.
- `BACKUP_HOUR`: o padrão é 3h, horário de Brasília.
- `BACKUP_KEEP_DAYS`: o padrão é 30 dias.
- A versão no ar (`NEXO_TAG`) é escrita pelo próprio deploy em outro arquivo.

### 4.4 Ficam fora do arquivo de produção

| Linha do `.env.example` | Por quê |
|---|---|
| `NODE_ENV` | O servidor já põe "produção" sozinho |
| `DATABASE_URL`, `REDIS_URL` | O servidor monta sozinho a partir das senhas acima |
| `DATABASE_URL_TEST` | Só para os testes automáticos |
| `EVOLUTION_PUBLIC_WEBHOOK_URL` | Só para desenvolvimento; a produção usa o webhook global |
| `STORAGE_LOCAL_DIR` | Só quando não há R2 (Plano B do Passo 4) |

---

## 5. Checklist final do go-live

Baseado no `docs/PLANO.md` (Task 33) e no `docs/operacao.md`. Marque cada item quando estiver feito.

**Bloqueia a entrada da Be essence (nada de cliente antes disto):**

- [ ] Sua conta de superadmin com o código do celular ativo e os 10 códigos reserva guardados fora do celular (Passo 11).
- [ ] R2 ligado nos dois buckets, cada um com a sua chave, e a chave pública do backup no servidor (Passos 4 e 5).
- [ ] Backup feito na hora com "backup ok", **restaurado num banco separado, conferido e apagado** (Passo 12).

**Preparar a Be essence no CRM:**

- [ ] Organização **Be essence** criada no Superadmin: plano **Premium**, fuso `America/Sao_Paulo`, admin = e-mail do Lucas (você informa).
- [ ] Instância `be-essence` vinculada no modo "vincular", que não mexe no webhook da Ana (Passo 14).
- [ ] Funil **"Atendimento Ana"** criado com as etapas da Ana (o Claude roda o comando).
- [ ] Agente "Ana" criado, chave gerada e colada no nó do workflow **original** da Ana (Passo 15).
- [ ] Leads dos últimos 60 dias carregados, com as datas originais (Passo 15).

**Go-live (Task 33):**

- [ ] Equipe da Be essence convidada (Lucas como admin e os atendentes); cada pessoa entrou com a própria senha.
- [ ] App instalado na tela inicial de cada celular: abrir o CRM no navegador do celular, menu, **Adicionar à tela inicial** (ou **Instalar app**).
- [ ] Lucas avisado sobre a tela "app não verificado" do Google, e a conta Google dele conectada.
- [ ] Teste real com o **seu** número, como paciente de teste:
  - [ ] a mensagem aparece na caixa em até 3 segundos;
  - [ ] a Ana responde e aparece o selo "Ana";
  - [ ] quando a Ana passa para humano, aparece o selo de handoff e o campo de resposta libera;
  - [ ] a resposta enviada pela caixa chega no seu celular;
  - [ ] o card anda no funil;
  - [ ] o agendamento criado vira evento no Google em até 30 segundos.
- [ ] No dia seguinte: o backup automático das 3h está no R2, a tela **Saúde** está sem erros e o diário foi atualizado com o que ficou para a v1.1.
- [ ] Sabido e combinado: a limpeza automática dos eventos brutos (que guardam mídia) fica para a v1.1. Até lá, o Claude acompanha o tamanho do banco.
- [ ] Se algo atrasar, a **primeira coisa a cortar** é a leitura dos eventos do Google, mantendo o envio do CRM para o Google.

---

## 6. Itens "a definir" e quem decide

| Item | Quem decide |
|---|---|
| OK do servidor novo e do plano (CPX32 ou CX33) | Você |
| Localização do servidor (a SPEC pede a mesma do atual) | O Claude confirma; você aprova |
| Versão do CRM para o teste de quinta (`v1` ou visual novo) | Você. Envio ao GitHub e merge só com o seu pedido. |
| Chave mestra da Evolution: o Claude copia entre servidores ou você cola | Você |
| Nomes dos buckets (sugestão `nexo-midia` e `nexo-backups`) | Você (o Claude sugere) |
| Onde guardar uma cópia das senhas geradas no servidor, sobretudo a `APP_ENCRYPTION_KEY`. Se o servidor se perder, o banco restaurado precisa dela para ler os tokens do WhatsApp e do Google. Hoje os documentos não dizem onde. | Você (o Claude propõe) |
| Usar o token da Cloudflare que você já tenha para o Claude criar os registros de DNS | Você |
| Aprovação obrigatória a cada deploy no GitHub | Você |
| Carga inicial da Ana: leitura do banco dela ou reenvio pelo n8n | Você (o Claude propõe) |
| Caminho alternativo, se o webhook global não puder funcionar junto com o da Ana | Você e o Claude, se acontecer |
| Rede privada entre o servidor atual e o novo (sugestão da SPEC; não bloqueia) | Você e o Claude, depois da validação |
