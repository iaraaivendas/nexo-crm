# Ligar a Ana (n8n) ao Nexo CRM

Este guia mostra como fazer o workflow da Ana avisar o CRM toda vez que ela atualiza um lead. A Ana continua funcionando do mesmo jeito: só ganha um passo a mais, que não trava nada se o CRM estiver fora do ar.

## O que acontece

1. A Ana conversa com o lead e grava o estado dele (`estado_lead`), como já faz hoje.
2. Logo depois, um nó **HTTP Request** novo manda esse estado para o CRM.
3. O CRM responde em menos de 300 ms com "recebido" e, em poucos segundos, cria ou move o card do lead no funil "Atendimento Ana".

Se o CRM não responder em 5 segundos, o nó desiste e a Ana segue normalmente.

## Antes de começar

- **Chave do agente.** No CRM, entre como superadmin, abra a organização, vá em **Agentes**, crie o agente "Ana" (funil "Atendimento Ana") e clique em **Gerar chave**. A chave aparece **uma vez só**: copie e guarde num lugar seguro. Ela começa com `nexo_`.
- **Endereço do CRM.** No teste, o endereço do túnel (ex.: `https://alguma-coisa.trycloudflare.com`). Em produção, `https://crm.iaraautomacoes.com.br`.

## Passo 1: duplicar o workflow (teste)

Nunca mexa primeiro no workflow que atende pacientes.

1. No n8n, abra o workflow da Ana (`40qdXGZaPwFinIZx`).
2. Menu **⋯** (canto superior direito) → **Duplicate**.
3. Dê o nome **Ana — cópia Nexo (teste)**.
4. Na cópia, troque a instância do WhatsApp para **`nexo-dev`** (o número de teste). Assim, nenhuma mensagem de teste chega a paciente de verdade.

## Passo 2: adicionar o nó que avisa o CRM

1. Na cópia, ache o nó que grava o `estado_lead` no Postgres.
2. Clique no **+** à direita dele e escolha **HTTP Request**.
3. Preencha:

| Campo | Valor |
| --- | --- |
| Method | `POST` |
| URL | `<endereço do CRM>/api/v1/agent/leads` |
| Authentication | `None` (a chave vai no cabeçalho abaixo) |
| Send Headers | ligado → Name `Authorization`, Value `Bearer <chave do agente>` |
| Send Body | ligado → Body Content Type `JSON` → Specify Body `Using JSON` |

4. No corpo (JSON), use os campos que a Ana já tem naquele ponto. Os quatro primeiros são obrigatórios:

```json
{
  "event_id": {{ JSON.stringify($execution.id + "-" + $json.telefone) }},
  "telefone": {{ JSON.stringify(String($json.telefone ?? "")) }},
  "status_funil": {{ JSON.stringify(String($json.status_funil ?? "")) }},
  "atualizado_em": {{ JSON.stringify($now.toISO()) }},
  "nome": {{ JSON.stringify($json.nome ?? null) }},
  "procedimento": {{ JSON.stringify($json.procedimento ?? null) }},
  "unidade": {{ JSON.stringify($json.unidade ?? null) }},
  "temperatura": {{ JSON.stringify($json.temperatura ?? null) }},
  "origem": {{ JSON.stringify($json.origem ?? null) }},
  "campanha": {{ JSON.stringify($json.campanha ?? null) }},
  "em_handoff": {{ $json.em_handoff ?? false }},
  "handoff": {
    "tipo": {{ JSON.stringify($json.handoff_tipo ?? null) }},
    "motivo": {{ JSON.stringify($json.handoff_motivo ?? null) }},
    "destino": {{ JSON.stringify($json.handoff_destino ?? null) }}
  },
  "pre_reserva": {{ JSON.stringify($json.pre_reserva ?? null) }},
  "opt_in_followup": {{ $json.opt_in_followup ?? false }}
}
```

Cada texto vai dentro de `{{ JSON.stringify(...) }}` **sem aspas em volta**: o `JSON.stringify` já põe as aspas e protege aspas e quebras de linha do texto (um `handoff_motivo` com aspas ou com Enter quebraria o JSON montado com `"{{ $json.x }}"`). O `?? null` faz um campo que a Ana não tem chegar como `null`, e não como texto vazio. `telefone` e `status_funil` passam por `String(...)` porque o CRM espera texto mesmo quando a coluna é numérica; se faltarem, o CRM responde `422` dizendo qual campo. Os dois campos de sim/não (`em_handoff`, `opt_in_followup`) ficam sem `JSON.stringify`: são `true` ou `false`.

Os nomes depois de `$json.` precisam ser os das colunas do `estado_lead` naquele ponto do fluxo. Se uma coluna tiver outro nome, troque só o que vem depois de `$json.`. Campos que a Ana não tem podem ser apagados do JSON (cuidado com a vírgula da linha anterior). O CRM aceita campo ausente ou `null`.

5. Em **Options**, adicione:
   - **Timeout**: `5000`
6. Nas configurações do nó (ícone de engrenagem → **Settings**), ligue **Continue On Fail** (em versões novas: **On Error → Continue**) e **Retry On Fail**, com **Max Tries** `3` e **Wait Between Tries** `5000`. O CRM aceita até 120 envios por minuto por agente; acima disso responde `429`, e o n8n tenta de novo sozinho.
7. Salve. Não mude nenhum outro nó.

### O que cada campo faz

- `event_id`: identifica o envio. Se o n8n repetir o mesmo envio, o CRM aplica uma vez só.
- `status_funil`: a etapa da Ana. O CRM converte para a etapa do funil pelo mapa do agente (`novo`, `informado`, `qualificado`, `pre_reservado`, `confirmado`, `pos_atendimento`, `no_show`, `inativo`).
- `atualizado_em`: quando a Ana atualizou. Um envio mais velho que o último aplicado é ignorado, para o card nunca voltar etapa por engano.
- `em_handoff` e `handoff`: quando a Ana passa o atendimento para a equipe, o card e a conversa ganham o selo "Handoff → destino" e a IA deixa de conduzir.

## Passo 3: testar

1. Do seu celular, mande uma mensagem para o número `nexo-dev`.
2. Em até 10 segundos, o card deve aparecer (ou mudar de etapa) no funil "Atendimento Ana" da organização de teste.
3. No n8n, abra a execução e veja o nó HTTP Request: a resposta deve ser `{"received": true, ...}`.

### Se não funcionar

| O nó responde | Significa | O que fazer |
| --- | --- | --- |
| `401` | Chave errada, revogada ou sem o `Bearer ` antes | Confira o cabeçalho; gere outra chave se preciso |
| `403 plan_limit` | A organização está no plano Essencial | Mude o plano da organização no Superadmin |
| `403 agent_inactive` | O agente foi desativado | Reative o agente no Superadmin |
| `422` | Faltou campo obrigatório ou formato errado | A resposta diz qual campo (`issues`) |
| `429` | Mais de 120 envios no mesmo minuto para este agente | O cabeçalho `Retry-After` diz quantos segundos esperar; com **Retry On Fail** ligado, o n8n reenvia. Comum só durante a carga inicial |
| Tempo esgotado | CRM fora do ar ou túnel caído | A Ana seguiu normalmente; veja o túnel/servidor |

Recebido (`202`) e o card não mudou? Abra **Superadmin › Saúde**: os eventos com erro (ex.: "status sem etapa mapeada: X") aparecem lá. No caso do status, inclua o status no mapa do agente.

**Plano B:** se o nó HTTP der qualquer problema em produção, desative só ele (botão de liga/desliga do nó). A Ana volta exatamente ao que era antes.

## Passo 4: produção (09/12, com o Matheus)

Repita o Passo 2 no workflow original, com o endereço de produção e a chave do agente da organização Be essence. Confirme com uma conversa real acompanhada.

## Carga inicial dos leads que já existem

Para trazer os leads que a Ana atendeu nos últimos 60 dias, com as datas originais (eles não contam como "novos" no período):

1. Exporte os leads como **CSV** ou **JSON**, com uma linha por lead e as colunas com os mesmos nomes dos campos acima (`telefone`, `status_funil`, `atualizado_em`, `nome`, `procedimento`…). `event_id` pode faltar: o script cria um.
2. Coloque o arquivo na pasta do projeto (`C:\dev\nexo`) e rode, nessa pasta:

```
pnpm --filter @nexo/api import:ana --file leads.csv --url <endereço do CRM> --key <chave do agente>
```

O script manda da linha mais antiga para a mais nova e, no fim, mostra quantos foram enviados e quais linhas foram recusadas (com o motivo). Ele pode ser rodado de novo sem duplicar cards.

A Ana e a carga usam a mesma cota de 120 envios por minuto. Por isso o script vai devagar: 60 por minuto, e 1.000 leads levam cerca de 17 minutos. A outra metade da cota fica livre para a Ana continuar atendendo. Se o CRM responder `429`, o script espera o tempo pedido e reenvia o mesmo lead, sem perder nenhum. Para ir mais devagar, acrescente `--por-minuto 30`.

## Assumir conversa (proposta: depende do ok do Matheus)

Decisão do Matheus (14/12/2026): na Caixa, o botão **"Assumir conversa"** fica sempre à mão enquanto a Ana atende. Ao clicar, a conversa passa para quem clicou, o campo de resposta libera e a Ana pausa naquele contato até alguém clicar **"Devolver para a Ana"**.

### O que o CRM já faz

- **Assumir** (`POST /api/org/conversations/:id/takeover`): a conversa deixa de estar com a Ana (`ai_handling = false`, o mesmo estado que a passagem de bastão deixa no CRM), fica atribuída a quem clicou e é marcada como pausada (`ai_paused = true`). A linha do tempo do contato registra "Rafael assumiu a conversa".
- Enquanto a conversa está pausada, os eventos da Ana (`POST /api/v1/agent/leads`) continuam movendo o card e preenchendo os campos, mas **não devolvem a conversa para ela**: o campo de resposta segue liberado.
- **Devolver** (`POST /api/org/conversations/:id/handback`): tira a pausa. A Ana volta a constar como atendendo se o card dela ainda estiver numa etapa aberta e sem bastão passado. A linha do tempo registra "Rafael devolveu a conversa para a Ana".

### Por que a Ana ainda não para sozinha

Quem decide se a Ana responde é o próprio workflow dela, no n8n, pelo estado do lead que ela grava no Postgres dela (é assim que a passagem de bastão a cala). O CRM só **recebe** esse estado: a Ana não lê nada do CRM, e as mensagens enviadas pela caixa não voltam como evento para o n8n. Por isso não existe, hoje, um jeito de o CRM calar a Ana sem mudar o n8n. Até a ligação abaixo existir, "Assumir conversa" organiza a equipe no CRM (quem atende e campo de resposta liberado), mas **a Ana pode continuar respondendo** pelo WhatsApp.

### Contrato proposto (CRM → n8n)

É o "webhook de volta" previsto na SPEC (F3 e seção "Depois"): o CRM avisa o n8n e o n8n grava `atendimento_humano` no estado do lead.

1. No n8n, um **workflow novo e separado** (o fluxo da Ana não muda): nó **Webhook** (POST) → nó Postgres que grava, no estado do lead daquele telefone, o campo que a Ana já consulta para não responder → responde `200`.
2. A cada "Assumir" ou "Devolver", o CRM chama esse webhook com o cabeçalho `Authorization: Bearer <segredo do webhook>` e o corpo:

```json
{
  "event_id": "4f0c2a8e-1d7b-4a52-9a37-0c1f3b2e9d10",
  "evento": "conversa.assumida",
  "telefone": "+5551996233390",
  "atendimento_humano": true,
  "por": { "id": "<id do usuário>", "nome": "Rafael" },
  "em": "2026-12-14T15:04:05.000Z"
}
```

   Em "Devolver", `evento` é `"conversa.devolvida"` e `atendimento_humano` é `false`.
3. Se o n8n não responder `2xx` em 5 segundos, o CRM tenta de novo (3 vezes, a cada 5 segundos). O mesmo `event_id` pode chegar mais de uma vez: grave só uma. Um aviso com `em` mais velho que o último aplicado para o telefone deve ser ignorado.
4. Teste primeiro numa cópia, com a instância `nexo-dev` e o número do Matheus, como no Passo 1.

### O que precisa do ok do Matheus

- Criar o workflow do webhook no n8n (primeiro a cópia de teste, depois a produção).
- Confirmar o nome do campo do Postgres da Ana que a faz ficar em silêncio (a SPEC fala em `atendimento_humano`) e o que "Devolver" faz: zerar o campo (a Ana volta a responder na hora) ou deixar correr o silêncio de 48 h.
- Onde o CRM guarda a URL e o segredo do webhook. Sugestão: no cadastro do agente (Superadmin › Agentes), com uma migration só aditiva (duas colunas novas, segredo cifrado). Com esse ok, o envio entra no CRM como uma fila no worker, com as tentativas acima.
