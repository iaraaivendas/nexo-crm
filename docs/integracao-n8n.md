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

## Assumir conversa (Nexo → n8n)

Decisões do Matheus (14/12 e 27/12/2026): na Caixa, o botão **"Assumir conversa"** fica à mão enquanto a Ana pode estar atendendo. Quem clica vira responsável pela conversa, o campo de resposta libera e a Ana se cala naquele contato até alguém clicar **"Devolver para a Ana"**. A Ana continua no n8n, falando pela Evolution.

### O que acontece

1. **Assumir** (`POST /api/org/conversations/:id/takeover`): a conversa fica atribuída a quem clicou e pausada (`ai_paused = true`). Na mesma transação, o Nexo grava um aviso para o n8n na tabela `agent_notices` (uma linha por conversa). A linha do tempo registra "Rafael assumiu a conversa".
2. O **worker** procura avisos a entregar a cada 5 segundos e chama o webhook do agente com o cabeçalho `Authorization: Bearer <segredo do webhook>`. Se o Redis estiver fora, o clique funciona do mesmo jeito e o aviso sai na rodada seguinte do worker.
3. O workflow **"Nexo - Assumir cala a Ana"**, no n8n, grava `atendimento_humano` no `estado_lead` daquele telefone e só então responde `200`.
4. A faixa da conversa mostra o estado real: "Avisando a Ana…", "Ana em silêncio." (só depois do `200` do n8n), "O aviso não chegou à Ana. Tentando de novo." ou "Agente sem ligação com o n8n: a Ana não foi avisada."
5. **Devolver** (`POST /api/org/conversations/:id/handback`) tira a pausa e grava o aviso `conversa.devolvida` do mesmo jeito. O n8n recua o `atualizado_em` e a Ana volta a responder tratando o contato como "atendimento retomado".

O botão aparece sempre que a organização tem um agente ativo com webhook configurado, mesmo que o Nexo ainda não saiba que a Ana está conduzindo aquele contato, porque ela ainda não manda eventos.

### O aviso

```json
{
  "event_id": "4f0c2a8e-1d7b-4a52-9a37-0c1f3b2e9d10",
  "evento": "conversa.assumida",
  "telefone": "+5551900000001",
  "atendimento_humano": true,
  "por": { "id": "<id do usuário>", "nome": "Rafael" },
  "em": "2026-12-28T15:04:05.000Z",
  "renovacao": false
}
```

- `evento` é `conversa.assumida`, `conversa.devolvida` ou `teste`. Em "Devolver", `atendimento_humano` é `false`.
- `teste` vem do botão **Testar ligação** do Superadmin: `telefone`, `atendimento_humano` e `por` vêm nulos, e o n8n responde `200` sem mexer em nenhum contato.
- Só uma resposta `2xx` conta como entregue. O Nexo espera 5 segundos e não segue redirecionamento.
- **Novas tentativas:** sem `2xx`, o Nexo tenta de novo depois de 5 s, 10 s, 20 s e assim por diante, até no máximo 5 minutos entre uma e outra, sem desistir. Um clique novo na mesma conversa substitui o aviso que ainda não saiu: só o mais novo vale.
- **Renovação:** o silêncio da Ana vence 48 h depois do `atualizado_em`. Por isso, 24 h depois de entregar um "Assumir", o worker manda o aviso de novo, com outro `event_id`, `em` igual ao momento da renovação e `renovacao: true`. Isso se repete até alguém devolver.
- Agente pausado, sem endereço ou sem segredo: o aviso fica como "sem ligação" e a tela avisa. Contato sem telefone: o aviso fica como "sem telefone".
- A mensagem de erro que aparece na tela nunca traz o endereço do webhook nem o segredo.

### O workflow do n8n

O arquivo [docs/n8n/nexo-assumir-cala-ana.json](n8n/nexo-assumir-cala-ana.json) é um workflow novo e separado: o fluxo da Ana não muda. Ele vem **inativo**, sem credencial e sem endereço real.

1. **Aviso do Nexo** (Webhook, POST, caminho `nexo-assumir`, Header Auth).
2. **Validar aviso** confere `event_id`, `evento`, `em` e o telefone (`55` + 10 ou 11 dígitos). Aviso inválido volta `400` sem gravar nada.
3. **É teste?** responde `200` sem tocar no banco.
4. **Gravar no estado_lead** (Postgres, consulta com parâmetros `$1` a `$4`, nunca texto concatenado). Tudo numa transação:
   - acha o telefone com e sem o nono dígito, no formato que já existir em `estado_lead` ou, se não houver, em `mensagens`; sem nenhum dos dois, usa o formato com o nono dígito;
   - registra o aviso em `nexo_avisos_assumir`: `event_id` repetido não muda nada, e aviso com `em` mais antigo que o último aplicado para o mesmo telefone é ignorado;
   - **Assumir** grava `status_funil = 'atendimento_humano'` e `atualizado_em = now()`, criando a linha se o telefone ainda não existir;
   - **Devolver** só altera quem está em `atendimento_humano`, `handoff` ou `aguardando_confirmacao_lucas`, recuando `atualizado_em` para 49 h atrás.
5. **Responder 200** só depois de gravar, com `aplicado`, `assumidos` e `devolvidos`.

A tabela `nexo_avisos_assumir` é criada uma vez, com [docs/n8n/nexo-assumir-tabela.sql](n8n/nexo-assumir-tabela.sql). Ela só acrescenta: não mexe em `estado_lead` nem em `mensagens`.

### Ligar e desligar

O passo a passo de ligação em produção e de volta atrás está em [docs/operacao.md](operacao.md#assumir-cala-a-ana-ligar-e-desligar). Cada passo que mexe no n8n, no Postgres da Ana ou em número real só acontece com o ok do Matheus na hora.

### O que só se prova com número real

- Evolution e Orkesio no mesmo número ao mesmo tempo.
- Se uma resposta enviada pelo Nexo também cala a Ana por 48 h, como já acontece com mensagem enviada por outro aparelho.
- O nó Postgres do n8n real com os parâmetros `$1` a `$4`.
- A gravação de um telefone que a Ana ainda não conhece: as outras colunas do `estado_lead` precisam aceitar vazio ou ter valor padrão.
- O silêncio é conferido quando a mensagem do lead chega. Uma resposta da Ana que já estava sendo montada no momento do clique ainda pode sair.
