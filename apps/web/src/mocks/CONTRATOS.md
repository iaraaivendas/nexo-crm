# Contratos da API usados pela interface (Nexo CRM v1)

Fonte: `docs/SPEC.md` (vence em conflito) e blocos *Interfaces* do `docs/PLANO.md`. O modo mock
(`VITE_MOCKS=1`, `src/mocks/router.ts`) implementa exatamente estas rotas; os tipos completos estão em
`src/features/<domínio>/types.ts` e são os mesmos citados abaixo.

## Convenções

- Todas as chamadas usam o cookie de sessão do Better Auth (`credentials: "include"`). JSON em `content-type: application/json`; uploads em `multipart/form-data`.
- Datas em ISO 8601 UTC (`"2026-12-07T13:05:00.000Z"`). A tela converte para o `organization.timezone`.
- Telefones em E.164 (`"+5551900000001"`). Valores em reais como `number` (`1500` = R$ 1.500,00).
- Listas simples voltam como **array** (como `GET /api/org/connections` no PLANO). Só três rotas têm envelope: contatos (`{ items, total }`), mensagens (`{ items, nextBefore }`) e agendamentos (`{ items, googleBlocks }`).
- Rotas `/api/org/*` resolvem a organização pela sessão (organização ativa). Nunca recebem `organizationId` do cliente.
- Respostas sem corpo: `204`.

### Erros

| Status | Corpo | Quando |
| --- | --- | --- |
| 401 | `{ error: "unauthorized" }` | sem sessão (a tela volta para `/login?redirect=…`) |
| 403 | `{ error: "forbidden" }` | papel sem permissão (ex.: `usuario` em rota de admin) |
| 403 | `{ error: "no_organization" }` | usuário sem organização ativa chamando `/api/org/*` |
| 403 | `{ error: "plan_limit", limit: LimitKey, requiredPlan: Plan | null }` | o plano não comporta a ação (abre o aviso "Disponível no plano …"; `null` quando nenhum plano comporta: "Limite do plano atingido") |
| 403 | `{ error: "read_only" }` | item que passou do limite do plano (funil ou conexão) |
| 403 | `{ error: "deal_forbidden", message }` | vendedor (`usuario`) editando card de outra pessoa, ou card sem responsável com algo além de se atribuir |
| 403 | `{ error: "contact_forbidden", message }` | vendedor editando contato cujo card mais recente não é dele |
| 404 | `{ error: "not_found" }` | id inexistente ou de outra organização |
| 409 | `{ error: "ai_handling" }` | envio numa conversa que a Ana está conduzindo |
| 409 | `{ error: "not_ai_handling" }` | "Assumir conversa" quando a Ana já não está atendendo |
| 409 | `{ error: "not_paused" }` | "Devolver para a Ana" numa conversa que ninguém assumiu |
| 409 | `{ error: "stage_in_use", stageId }` | remover etapa usada pelo mapa de um agente |
| 409 | `{ error: "stage_has_deals", stageId, count }` | remover etapa que ainda tem cards |
| 409 | `{ error: "fora_do_horario", openingHours: TimeRange[] }` | agendamento fora do funcionamento da unidade sem `confirmOutsideHours: true` |
| 409 | `{ error: "duplicate", existingId }` | contato com telefone já cadastrado |
| 409 | `{ error: "<código>" }` | outros conflitos listados em cada rota |
| 422 | `{ error: "validation", issues: { path: string[]; message: string }[] }` | corpo inválido |
| 4xx | `{ code: string, message: string }` | erros do Better Auth (`/api/auth/*`) |

```ts
type LimitKey = "pipelines" | "stagesPerPipeline" | "users" | "whatsappConnections" | "agentApi" | "iaModule";
type Plan = "essencial" | "profissional" | "premium";
```

## Sessão e conta (Better Auth + `/api/me`)

| Método | Caminho | Corpo | Resposta |
| --- | --- | --- | --- |
| POST | `/api/auth/sign-in/email` | `{ email, password }` | `200 { redirect: false, token, user }` + cookie · `401 { code: "INVALID_EMAIL_OR_PASSWORD" }` |
| POST | `/api/auth/sign-up/email` | `{ name, email, password }` | `200 { token, user }` + cookie · `422 { code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" }` (só no fluxo de convite) |
| POST | `/api/auth/sign-out` | `{}` | `200 { success: true }` |
| POST | `/api/auth/request-password-reset` | `{ email, redirectTo }` | `200 { status: true }` (sempre, para não revelar e-mails) |
| POST | `/api/auth/reset-password` | `{ token, newPassword }` | `200 { status: true }` · `400 { code: "INVALID_TOKEN" }` |
| GET | `/api/invitations/:id` | — (pública) | `InvitationPreview` · `404` |
| POST | `/api/auth/organization/accept-invitation` | `{ invitationId }` | `200 { invitation, member }` · `400 INVITATION_NOT_FOUND` · `403 YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION` |
| GET | `/api/me` | — | `Me` · `401` |

O link do e-mail de recuperação aponta para `/recuperar-senha?token=…`; o do convite, para `/convite/:invitationId`.

```ts
interface Me {
  user: { id: string; name: string; email: string; role: "superadmin" | "user" };
  organization: {
    id: string; name: string; slug: string; plan: Plan; limits: PlanLimits;
    timezone: string; logoUrl: string | null;
  } | null;
  membership: { role: "admin" | "usuario" } | null;
}
interface InvitationPreview {
  id: string; email: string; organizationName: string; role: "admin" | "usuario";
  status: "pending" | "accepted" | "rejected" | "canceled"; expiresAt: string;
}
```

## Organização e time

| Método | Caminho | Corpo / query | Resposta | Papel |
| --- | --- | --- | --- | --- |
| GET | `/api/org` | — | `Organization` | todos |
| PATCH | `/api/org` | `{ name?, timezone? }` | `Organization` | admin |
| POST | `/api/org/logo` | multipart `file` (imagem ≤ 1 MB) | `{ logoUrl }` | admin |
| DELETE | `/api/org/logo` | — | `204` | admin |
| GET | `/api/org/members` | — | `Member[]` (ativos primeiro) | todos |
| PATCH | `/api/org/members/:id` | `{ active?: boolean, role?: "admin" \| "usuario" }` | `Member` · `409 { error: "self" }` · `403 plan_limit users` ao reativar | admin |
| GET | `/api/org/invitations` | — | `Invitation[]` (só pendentes) | admin |
| POST | `/api/org/invitations` | `{ email, role }` | `201 Invitation` · `403 plan_limit users` · `409 already_member \| already_invited` | admin |
| DELETE | `/api/org/invitations/:id` | — | `204` | admin |

```ts
interface Organization { id: string; name: string; slug: string; logoUrl: string | null; timezone: string; plan: Plan; limits: PlanLimits }
interface Member { id: string /* vínculo */; userId: string; name: string; email: string; role: "admin" | "usuario"; active: boolean; createdAt: string }
interface Invitation { id: string; email: string; role: "admin" | "usuario"; status: "pending"; expiresAt: string; createdAt: string }
```

Limite `users` = membros ativos + convites pendentes.

## Conexões de WhatsApp

| Método | Caminho | Resposta | Papel |
| --- | --- | --- | --- |
| GET | `/api/org/connections` | `Connection[]` | todos |
| POST | `/api/org/connections/:id/connect` | `ConnectionQr` · `403 read_only` | admin |
| GET | `/api/org/connections/:id/qr` | `ConnectionQr` (a tela renova a cada 5 s até `status: "connected"`) | admin |

```ts
type ConnectionStatus = "connected" | "disconnected" | "connecting";
type ConnectionProvider = "evolution" | "uazapi" | "meta";
interface Connection { id: string; instanceName: string; provider: ConnectionProvider; phone: string | null; profileName: string | null; status: ConnectionStatus; lastEventAt: string | null; readOnly: boolean }
interface ConnectionQr { status: ConnectionStatus; qrBase64: string | null /* data URL */ }
```

## Caixa

| Método | Caminho | Corpo / query | Resposta |
| --- | --- | --- | --- |
| GET | `/api/org/conversations` | `?filter=todas\|minhas\|nao_atribuidas\|aguardando\|resolvidas&q=` | `ConversationSummary[]` (ordem `lastMessageAt desc`) |
| GET | `/api/org/conversations/counts` | — | `ConversationCounts` |
| GET | `/api/org/conversations/:id` | — | `ConversationDetail` |
| PATCH | `/api/org/conversations/:id` | `{ assignedTo?: string \| null, status?: "aberta" \| "resolvida" }` | `ConversationDetail` (grava timeline `atribuicao`) |
| POST | `/api/org/conversations/:id/read` | — | `204` (zera `unread`) |
| POST | `/api/org/conversations/:id/takeover` | — | `ConversationDetail` (`aiHandling: false`, `aiPaused: true`, atribuída a quem clicou; timeline `sistema` "assumiu a conversa") · `409 not_ai_handling` |
| POST | `/api/org/conversations/:id/handback` | — | `ConversationDetail` (`aiPaused: false`; `aiHandling` volta se o card ainda for da Ana; timeline `sistema` "devolveu a conversa para a Ana") · `409 not_paused` |
| GET | `/api/org/conversations/:id/messages` | `?before=<nextBefore>` (cursor opaco; data ISO ainda aceita) | `MessagePage` (50 por página, ordem crescente; mensagens no mesmo instante não se perdem) |
| POST | `/api/org/conversations/:id/messages` | JSON `{ text }` ou multipart `file` (+ `text` opcional, ≤ 16 MB) | `201 Message` (`status: "enviando"`) · `409 ai_handling` |
| POST | `/api/org/messages/:id/retry` | — | `Message` (`status: "enviando"`) · `409 { error: "not_failed" }` |

Filtros: `todas` = abertas; `minhas` = abertas atribuídas a quem pede; `nao_atribuidas` = abertas sem responsável; `aguardando` = abertas com `awaitingSince` (definição do PLANO, Task 30); `resolvidas` = `status: "resolvida"`. `q` busca nome ou dígitos do telefone (≥ 3).

```ts
type MessageAuthor = { type: "contact" } | { type: "user"; id: string; name: string } | { type: "agent"; id: string; name: string } | { type: "team_phone" };
type MessageStatus = "enviando" | "enviada" | "entregue" | "lida" | "falhou";
interface Message {
  id: string; conversationId: string; direction: "in" | "out"; author: MessageAuthor;
  type: "text" | "image" | "audio" | "video" | "document" | "sticker" | "location" | "contact" | "other";
  text: string | null;
  media: { url: string | null /* URL assinada, 15 min */; mimetype: string; fileName: string | null; size: number | null; durationSec: number | null } | null;
  status: MessageStatus | null /* null nas recebidas */; error: string | null; sentAt: string;
}
interface Handoff { active: boolean; to: string | null; reason: string | null; since: string | null }
interface ConversationSummary {
  id: string;
  contact: { id: string; name: string; phone: string; avatarUrl: string | null };
  status: "aberta" | "resolvida";
  assignedTo: { id: string; name: string } | null;
  unread: number; lastMessageAt: string;
  lastMessage: { text: string; type: Message["type"]; author: MessageAuthor } | null;
  aiHandling: boolean;        // card no pipeline do agente, etapa aberta, sem handoff e sem humano
  aiPaused: boolean;          // alguém clicou "Assumir conversa": a Ana fica pausada até devolverem
  handoff: Handoff | null;
  awaitingSince: string | null;
  deal: { id: string; pipelineId: string; stageId: string; stageName: string; stageColor: string } | null;
}
interface ConversationDetail extends ConversationSummary { connection: { id: string; status: ConnectionStatus } }
interface ConversationCounts { todas: number; minhas: number; nao_atribuidas: number; resolvidas: number; aguardando: number; unread: number /* abertas com não lida: selo da navegação */ }
interface MessagePage { items: Message[]; nextBefore: string | null } // cursor opaco: repasse como veio
```

## Contatos

| Método | Caminho | Corpo / query | Resposta |
| --- | --- | --- | --- |
| GET | `/api/org/contacts` | `?q&tag&stageId&origin&from&to&limit=50&offset=0` | `{ items: ContactSummary[]; total: number }` |
| GET | `/api/org/contacts/facets` | — | `{ tags: { name: string; count: number }[]; origins: { name: string; count: number }[] }` (registrar antes de `/:id`) |
| POST | `/api/org/contacts` | `ContactCreate` | `201 ContactDetail` · `409 { error: "duplicate", existingId }` · `422` |
| GET | `/api/org/contacts/:id` | — | `ContactDetail` |
| PATCH | `/api/org/contacts/:id` | `ContactPatch` | `ContactDetail` (timeline `edicao`) · `403 contact_forbidden` (usuario cujo card mais recente do contato não é dele) |
| GET | `/api/org/contacts/:id/timeline` | `?type=mensagem,etapa,handoff,agendamento,atribuicao,edicao,sistema` | `TimelineEvent[]` (mais novos primeiro) |
| POST | `/api/org/contacts/:id/conversations` | — | `ConversationDetail` (abre ou cria na conexão padrão) |

```ts
interface ContactSummary {
  id: string; name: string; phone: string; email: string | null; origin: string | null; tags: string[];
  avatarUrl: string | null; createdAt: string; lastMessageAt: string | null;
  deal: { id: string; pipelineId: string; pipelineName: string; stageId: string; stageName: string; stageColor: string } | null;
}
interface ContactDetail extends ContactSummary {
  notes: string | null; optIn: boolean | null; fields: Record<string, unknown>;
  ai: { procedimento: string | null; unidade: string | null; temperatura: "frio" | "morno" | "quente" | null; statusFunil: string | null;
        handoff: Handoff | null; preReserva: string | null; optInFollowup: boolean | null; updatedAt: string } | null;
  conversation: { id: string; status: "aberta" | "resolvida"; assignedTo: { id: string; name: string } | null; lastMessageAt: string | null; lastMessageText: string | null } | null;
  appointments: Appointment[];
}
interface ContactCreate { name: string; phone: string; email?: string | null; origin?: string | null; tags?: string[]; notes?: string | null }
type ContactPatch = Partial<Omit<ContactCreate, "phone">>;
type TimelineAuthor = { type: "user"; id: string; name: string } | { type: "agent"; id: string; name: string } | { type: "contact" } | { type: "system" };
type TimelineEvent = { id: string; occurredAt: string; author: TimelineAuthor } & (
  | { type: "mensagem"; data: { conversationId: string; count: number; firstAt: string; lastAt: string; byAuthor: { name: string; count: number }[]; lastText: string | null } }
  | { type: "etapa"; data: { pipelineName: string; from: { name: string; color: string } | null; to: { name: string; color: string }; fromPipelineName: string | null; note: string | null } }
  | { type: "handoff"; data: { active: boolean; to: string | null; reason: string | null; preReserva: string | null } }
  | { type: "agendamento"; data: { appointmentId: string; action: "criado" | "alterado" | "cancelado"; startsAt: string; status: string; subject: string; locationName: string } }
  | { type: "atribuicao"; data: { to: { id: string; name: string } | null } }
  | { type: "edicao"; data: { fields: string[] } }
  | { type: "sistema"; data: { text: string } }
);
```

`mensagem` é um resumo por dia (não uma linha por mensagem), para a linha do tempo não virar a conversa inteira.

## Importação (só admin)

O navegador lê o arquivo e manda o texto em `content`; a API processa e descarta (nada guardado, nada no log). Prévia e confirmação recebem o mesmo corpo.

| Método | Caminho | Corpo | Resposta |
| --- | --- | --- | --- |
| POST | `/api/org/imports/contacts/preview` | `{ content, mapping: { phone, name?, email?, tags?, origin?, notes? } }` (valor = nome da coluna) | `{ totals: { criar, atualizar, igual, recusar }, rows: ContactPreviewRow[] }` · `422` coluna que não existe |
| POST | `/api/org/imports/contacts` | igual à prévia | `{ totals, batchId }` (`batchId` null quando nada mudou) |
| POST | `/api/org/imports/history/preview` | `HistoryRequest` | `{ totals: { novas, repetidas, sistema, recusadas }, conversations: { novas, existentes }, contactsToCreate, refused: { line, reason }[] }` |
| POST | `/api/org/imports/history` | igual à prévia | `{ totals, batchId }` (`batchId` null quando nada mudou) |
| GET | `/api/org/imports` | — | `{ items: ImportBatchItem[] }` (as 20 últimas, da mais nova para a mais antiga) |
| POST | `/api/org/imports/:id/undo/preview` | — | `UndoSummary` (o que sairia, sem mudar nada) · `404` · `409 import_undone` · `409 import_expired` |
| POST | `/api/org/imports/:id/undo` | — | `UndoSummary` (o que saiu) · mesmos erros da prévia |

```ts
interface ContactPreviewRow { line: number; action: "criar" | "atualizar" | "igual" | "recusar"; reason?: string; name?: string; phone?: string; changes?: string[] }
type HistoryRequest =
  | { format: "whatsapp"; content: string; contactId: string; connectionId: string; clinicAuthor: string }
  | { format: "csv"; content: string; connectionId: string; contactAuthors: string[] };
interface UndoSummary {
  remove: { mensagens: number; conversas: number; contatos: number; revertidos: number };
  keep: { conversas: number; contatos: number; revertidos: number };
}
interface ImportBatchItem {
  id: string; kind: "contatos" | "historico"; format: "csv" | "whatsapp"; createdAt: string;
  createdByName: string | null; totals: Record<string, number>; status: "ativa" | "desfeita";
  undoneAt: string | null; undoneByName: string | null; undoUntil: string; canUndo: boolean;
  result: UndoSummary | null;
}
```

No mock, a importação de contatos segue as regras da API (só preenche o vazio, soma tags, não mexe no opt-in); a de histórico só conta as mensagens do arquivo e não grava nada.

**Desfazer** (só admin, até 7 dias depois): tira só o que aquela importação gravou. Mensagem que chegou ou foi enviada depois, conversa com responsável, aviso ou card, contato editado ou usado (card, agendamento, outra conversa) e campo mudado à mão ficam como estão e entram em `keep`. Não há refazer: para trazer de volta, importa-se o arquivo de novo. No mock, desfazer tira os contatos criados e devolve os campos preenchidos; o histórico só muda o status do lote.

## Funis e cards

| Método | Caminho | Corpo / query | Resposta | Papel |
| --- | --- | --- | --- | --- |
| GET | `/api/org/pipelines` | — | `Pipeline[]` (inclui arquivados) | todos |
| POST | `/api/org/pipelines` | `{ name }` | `201 Pipeline` · `403 plan_limit pipelines` | admin |
| PATCH | `/api/org/pipelines/:id` | `PipelinePatch` | `Pipeline` · `409 default_pipeline` (arquivar o padrão) · `403 plan_limit` (desarquivar além do limite) · `403 read_only` | admin |
| PUT | `/api/org/pipelines/:id/stages` | `StageInput[]` (lista completa, na ordem) | `Pipeline` · `403 plan_limit stagesPerPipeline` · `409 stage_in_use \| stage_has_deals` | admin |
| GET | `/api/org/deals` | `?pipelineId&assignedTo=<id>\|me\|none&tag&stageId&from&to&q` | `Deal[]` | todos |
| GET | `/api/org/deals/:id` | — | `Deal` · `404` | todos |
| POST | `/api/org/deals` | `DealCreate` | `201 Deal` · `403 read_only` | todos |
| PATCH | `/api/org/deals/:id` | `DealPatch` | `Deal` (timeline `etapa`, evento `deal.moved`) · `403 read_only` · `403 deal_forbidden` | admin: todos · usuario: só o card em que é o responsável (sem responsável: só `{ assignedTo: <ele> }`) |

```ts
interface Stage { id: string; name: string; key: string; color: string; order: number; kind: "open" | "won" | "lost"; isInitial: boolean; usedByAgent: boolean }
interface Pipeline { id: string; name: string; isDefault: boolean; autoCreateDeals: boolean; archivedAt: string | null; readOnly: boolean; usedByAgent: boolean; dealCount: number; stages: Stage[] }
interface PipelinePatch { name?: string; isDefault?: boolean; autoCreateDeals?: boolean; archivedAt?: string | null }
interface StageInput { id?: string /* sem id = nova; ausente da lista = removida */; name: string; key: string; color: string; order: number; kind: "open" | "won" | "lost"; isInitial: boolean }
interface Deal {
  id: string; pipelineId: string; stageId: string; title: string; value: number | null;
  contact: { id: string; name: string; phone: string; origin: string | null };
  conversationId: string | null; assignedTo: { id: string; name: string } | null; tags: string[];
  fields: { procedimento?: string; unidade?: string; temperatura?: "frio" | "morno" | "quente"; pre_reserva?: string; [k: string]: unknown };
  origin: "manual" | "auto" | "agent"; aiHandling: boolean; handoff: Handoff | null;
  enteredStageAt: string; lastInteractionAt: string | null;
  nextAppointment: { id: string; startsAt: string; status: AppointmentStatus } | null;
  unread: number; createdAt: string;
}
interface DealCreate { pipelineId: string; stageId?: string; contactId: string; title?: string; value?: number | null; assignedTo?: string | null; tags?: string[] }
interface DealPatch { stageId?: string; pipelineId?: string; title?: string; value?: number | null; assignedTo?: string | null; tags?: string[]; fields?: Deal["fields"] }
```

## Agenda

| Método | Caminho | Corpo / query | Resposta | Papel |
| --- | --- | --- | --- | --- |
| GET | `/api/org/locations` | — | `Location[]` | todos |
| POST | `/api/org/locations` | `LocationInput` | `201 Location` | admin |
| PATCH | `/api/org/locations/:id` | `Partial<LocationInput>` | `Location` | admin |
| DELETE | `/api/org/locations/:id` | — | `204` · `409 { error: "location_in_use" }` (tem agendamento futuro) | admin |
| GET | `/api/org/appointments` | `?from&to&professionalId&locationId&status=confirmado,pre_reservado` | `AppointmentList` | todos |
| POST | `/api/org/appointments` | `AppointmentInput` | `201 Appointment` · `409 fora_do_horario` | todos |
| PATCH | `/api/org/appointments/:id` | `Partial<AppointmentInput>` | `Appointment` · `409 fora_do_horario` | todos |

```ts
type AppointmentStatus = "pre_reservado" | "confirmado" | "realizado" | "nao_compareceu" | "cancelado";
interface Appointment {
  id: string; contact: { id: string; name: string; phone: string }; dealId: string | null;
  professional: { id: string; name: string }; location: { id: string; name: string };
  startsAt: string; endsAt: string; durationMin: number; subject: string; notes: string | null;
  status: AppointmentStatus; sync: { status: "ok" | "pendente" | "erro"; error: string | null } | null /* null = profissional sem Google */;
}
interface GoogleBlock { id: string; professionalId: string; start: string; end: string; title: string }
interface AppointmentList { items: Appointment[]; googleBlocks: GoogleBlock[] }
interface AppointmentInput {
  contactId: string; dealId?: string | null; professionalId: string; locationId: string;
  startsAt: string; durationMin: number; subject: string; notes?: string | null; status: AppointmentStatus;
  confirmOutsideHours?: boolean;
}
interface TimeRange { start: string /* "09:00" */; end: string }
interface Location { id: string; name: string; address: string | null; openingHours: Partial<Record<"0" | "1" | "2" | "3" | "4" | "5" | "6", TimeRange[]>> }
type LocationInput = Omit<Location, "id">;
```

## Google Calendar (conta de quem está logado)

| Método | Caminho | Corpo | Resposta |
| --- | --- | --- | --- |
| GET | `/api/org/google` | — | `GoogleLink` |
| GET | `/api/org/google/connect` | — | `{ url }` (a tela faz `location.assign(url)`; o callback volta para `/configuracoes/minha-conta?google=conectado`) |
| GET | `/api/org/google/calendars` | — | `GoogleCalendar[]` · `409 { error: "google_not_connected" }` |
| PATCH | `/api/org/google` | `{ calendarId }` | `GoogleLink` |
| DELETE | `/api/org/google` | — | `204` |

```ts
interface GoogleLink { connected: boolean; email: string | null; calendarId: string | null; calendarName: string | null; lastSyncAt: string | null; lastError: string | null }
interface GoogleCalendar { id: string; summary: string; primary: boolean }
```

## Painel e relatórios

`GET /api/org/dashboard?from&to&pipelineId?&locationId?` → `Dashboard`. `from` inclusivo, `to` exclusivo; o período anterior tem a mesma duração e termina em `from`. `pipelineId` inexistente ou que não é UUID cai no funil padrão; `locationId` que não é UUID é ignorado. A unidade filtra só os números da agenda. `messagesByAuthorWeekly` traz todas as semanas do período, com zero onde não houve mensagem.

```ts
interface Metric { value: number | null; previous: number | null; delta: number | null /* (value - previous) / previous */ }
interface FunnelStage {
  stageId: string; stageKey: string; name: string; color: string; kind: "open" | "won" | "lost";
  entered: number; exited: number; now: number;
  conversionFromPrevious: number | null; avgTimeInStageSec: number | null;
}
interface Dashboard {
  period: { from: string; to: string }; previous: { from: string; to: string };
  pipeline: { id: string; name: string } | null;
  cards: {
    newContacts: Metric;
    openConversations: Metric & { unassigned: number };   // retrato de agora: previous = null
    awaitingHuman: Metric;                                // retrato de agora: previous = null
    firstResponseMedianSec: Metric;
    humanAfterHandoffMedianSec: Metric & { handoffs: number };
    appointments: Metric & { confirmed: number };         // confirmed = confirmado + realizado
    attendanceRate: Metric & { noShow: number };          // 0–1
    wonValue: Metric & { count: number };                 // R$
  };
  funnel: FunnelStage[];
  leadsPerDay: { date: string /* YYYY-MM-DD no fuso da org */; count: number }[];
  messagesByAuthorWeekly: { week: string /* segunda-feira */; agent: number; humans: number }[];
  appointmentsByStatus: { status: AppointmentStatus; count: number }[];
  appointmentsByLocation: { locationId: string; name: string; count: number }[];
  upcomingAppointments: Appointment[];                    // hoje e amanhã, ainda por acontecer
  awaitingHumanList: { conversationId: string; contact: { id: string; name: string }; lastMessageText: string | null; waitingSince: string }[];
}
```

## Agentes (leitura do admin)

`GET /api/org/agents` → `Agent[]` (admin).

```ts
interface ApiKey { id: string; prefix: string /* 12 primeiros caracteres */; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }
interface Agent { id: string; name: string; pipeline: { id: string; name: string }; stageMap: Record<string, string>; fieldMap: Record<string, string>; active: boolean; lastEventAt: string | null; lastError: string | null; keys: ApiKey[] }
```

## Superadmin

| Método | Caminho | Corpo | Resposta |
| --- | --- | --- | --- |
| GET | `/api/superadmin/organizations` | — | `OrgSummary[]` |
| POST | `/api/superadmin/organizations` | `{ name, slug, timezone, plan, adminEmail }` | `201 OrgSummary` (cria convite `admin`) · `409 { error: "slug_taken" }` |
| GET | `/api/superadmin/organizations/:id` | — | `OrgDetail` |
| PATCH | `/api/superadmin/organizations/:id` | `{ plan?, limitOverrides? }` | `OrgDetail` |
| POST | `/api/superadmin/organizations/:id/enter` | — | `200 { organizationId }` (define a organização ativa; grava `audit_log`) |
| POST | `/api/superadmin/organizations/:id/connections` | `{ instanceName, mode: "link" \| "create" }` (Evolution, sem `provider`) ou `{ provider: "uazapi", instanceName, mode: "create" }` ou `{ provider: "uazapi", instanceName, mode: "link", token }` | `201 Connection` (nunca traz o token) · `403 plan_limit whatsappConnections` · `409 instance_taken` · `422` (nome ou token inválido; `link` na Uazapi sem token) · `503 uazapi_not_configured` · `422 uazapi_invalid_instance` · `502 uazapi_webhook_failed` |
| POST | `/api/superadmin/organizations/:id/agents` | `{ name, pipelineId, stageMap, fieldMap }` | `201 Agent` · `403 plan_limit agentApi` |
| POST | `/api/superadmin/organizations/:id/agents/:agentId/keys` | — | `201 { id, prefix, plain }` (`plain` só aqui) |
| DELETE | `/api/superadmin/organizations/:id/agents/:agentId/keys/:keyId` | — | `204` (revoga) |
| GET | `/api/superadmin/health` | — | `Health` |
| POST | `/api/superadmin/health/reprocess/:eventId` | — | `200 { id, processedAt, error }` |

```ts
interface OrgSummary {
  id: string; name: string; slug: string; plan: Plan; timezone: string; createdAt: string; membersCount: number;
  connectionStatus: ConnectionStatus | null /* pior estado entre as conexões */; connectionPhone: string | null;
  lastEventAt: string | null; errorsLast24h: number;
}
interface OrgDetail extends OrgSummary { limits: PlanLimits; limitOverrides: Partial<PlanLimits>; connections: Connection[]; members: Member[]; agents: Agent[]; pipelines: { id: string; name: string; stages: { key: string; name: string }[] }[] /* só os ativos, etapas na ordem */ }
interface Health {
  events: { id: string; source: "evolution" | "agent_api" | "uazapi"; organization: { id: string; name: string } | null; event: string; origin: string; receivedAt: string; processedAt: string | null; error: string | null }[];
  connections: { organization: { id: string; name: string }; instanceName: string; status: ConnectionStatus; lastEventAt: string | null }[];
  googleLinks: { organization: { id: string; name: string }; userName: string; lastSyncAt: string | null; lastError: string | null }[];
  pendingEvents: { olderThanMinutes: number /* 5 */; count: number; oldestReceivedAt: string | null } /* sem processar nem erro há mais de 5 min: job perdido ou worker parado */;
}
```

## Tempo real

WebSocket em `GET /ws` (cookie de sessão), mensagens JSON no formato `RealtimeEvent` de `@nexo/shared`:
`message.created`, `message.updated`, `conversation.updated`, `deal.moved`, `connection.updated`, `appointment.updated`, `contact.updated`.
A tela só invalida as consultas afetadas; o selo da Caixa vem de `GET /api/org/conversations/counts` (`unread`).

---

## Decisões da interface

Quando o PLANO não fecha com a SPEC, a SPEC venceu. O que a tela precisou e o PLANO não definia ficou assim:

1. **Envelope das listas.** O PLANO mostra `GET /api/org/connections → [ … ]`; todas as listas simples seguem o mesmo padrão (array). Só contatos, mensagens e agendamentos têm envelope porque carregam paginação ou dados irmãos.
2. **Prévia pública do convite** `GET /api/invitations/:id`: a tela de convite precisa mostrar organização, e-mail e papel antes de existir sessão. O aceite usa o fluxo do Better Auth: `sign-up/email` (ou `sign-in/email`, em "Já tenho conta") e depois `organization/accept-invitation`.
3. **Contagens da Caixa** `GET /api/org/conversations/counts`: alimentam as abas e o selo da navegação sem baixar as listas.
4. **Filtro `aguardando`** na Caixa, com a mesma definição do card "Aguardando humano" do painel (SPEC, Painel: cada número abre a lista correspondente).
5. **Detalhe da conversa** `GET /api/org/conversations/:id` com o estado da conexão, e **marcar como lida** `POST /api/org/conversations/:id/read`.
6. **Envio com WhatsApp desconectado**: a API aceita e a mensagem termina em `status: "falhou"` com `error` (o mesmo caminho de falha do PLANO); a tela mostra o aviso fixo "WhatsApp desconectado" e "Tentar de novo".
7. **Time**: `GET` e `DELETE /api/org/invitations` para listar e cancelar convites pendentes; `PATCH /api/org/members/:id` aceita também `role` (SPEC: "Time (convites, papéis)"); ninguém desativa nem rebaixa a si mesmo (`409 self`).
8. **Logo** por `POST/DELETE /api/org/logo` em multipart, separado do `PATCH /api/org` em JSON.
9. **Google**: `GET /api/org/google` devolve o estado do vínculo de quem está logado; `GET /api/org/google/connect` devolve `{ url }` em JSON (a tela redireciona).
10. **Agentes e chaves**: a SPEC põe a criação de agentes e chaves no Superadmin. Configurações › Agentes é leitura para o admin (`GET /api/org/agents`); no plano Essencial o botão "Conectar agente" abre o aviso "Disponível no plano Profissional", como pede a SPEC F6.
11. **Novo funil** nasce com três etapas: Novo (inicial), Ganho (ganho) e Perdido (perda). Etapa com cards não pode ser removida (`409 stage_has_deals`): a tela pede para mover os cards antes.
12. **Agendamento fora do horário**: o PLANO fala em `warning: "fora_do_horario"` e confirmação com `confirmOutsideHours: true`; a forma escolhida foi `409 { error: "fora_do_horario", openingHours }`, para nada ser gravado antes de a pessoa confirmar.
13. **Agenda dia/semana/mês**: a SPEC pede "calendário dia/semana/mês" (o pedido citava semana e dia no celular). As três vistas existem; no celular a vista inicial é o dia.
14. **Painel**: `Metric` traz `value`, `previous` e `delta`; os cartões de retrato do momento (conversas abertas, aguardando humano) vêm com `previous: null` e não mostram variação. O funil traz também `exited` e `avgTimeInStageSec` para a tabela de Relatórios, e `appointmentsByLocation` para a quebra por unidade. Widgets marcados como v1.1 no layout (origem dos leads, equipe, personalizar) ficaram de fora.
15. **Superadmin dentro de uma organização** ("Entrar como") recebe `membership: { role: "admin" }` em `/api/me`, para ver a organização como o admin vê.
16. **Valores** em reais como número (`value: 1500`), não em centavos.
17. **Som de mensagem nova** sintetizado com Web Audio (um "plim" curto), sem arquivo de áudio; o título da aba mostra `(n) Nexo CRM`.
18. **"Adicionar observação"** que aparece no layout do contato não tem rota no PLANO; as observações ficam no campo `notes` do contato (`PATCH /api/org/contacts/:id`).
19. **Cartões do Painel**: o layout tem seis cartões e a SPEC pede também o "tempo da 1ª resposta"; com a separação IA × humano (escolha do construtor na SPEC F8) ficaram oito cartões em grade 4 × 2 (2 colunas no celular): novos contatos, conversas abertas, aguardando humano, 1ª resposta, resposta humana, agendamentos, comparecimento e vendas fechadas. Os dois tempos são medianas e não correspondem a uma lista: o link deles abre Relatórios com o mesmo período.
20. **Links dos números do Painel**: novos contatos → `/contatos?from&to`; conversas abertas → `/caixa`; aguardando humano → `/caixa?filter=aguardando`; agendamentos → `/agenda?from&to` (e `locationId`, quando há unidade filtrada); comparecimento → `/agenda?from&to&status=nao_compareceu`; cada barra de "Agendamentos por estado" → `/agenda?from&to&status=<estado>`; vendas fechadas e cada barra do funil → `/funil?pipelineId&stageId`. A barra do funil conta as **entradas** na etapa no período (base da conversão); o quadro do Funil mostra os cards que estão na etapa **agora**, número que a tabela de Relatórios também traz (`now`).
21. **Período na URL**: datas como `YYYY-MM-DD` no fuso da organização (`?from=2026-12-01&to=2026-12-07`, fim inclusivo); a tela converte para ISO com fim exclusivo antes de chamar `GET /api/org/dashboard`. Sem `from`/`to` na URL, o período é "30 dias" terminando hoje. Trocar período, funil ou unidade substitui a entrada do histórico em vez de empilhar.
22. **`appointments.confirmed`** soma `confirmado` + `realizado` (como no contrato acima), e o cartão diz isso por extenso ("26 confirmados ou realizados") para não parecer que contradiz a barra "Confirmados" do widget de estados.
23. **Card pelo id** `GET /api/org/deals/:id`: o painel lateral da Caixa recebe só o `dealId` da conversa e precisa do card completo (etapa, responsável, valor, tags, campos da IA) sem baixar o funil inteiro.
24. **Painel lateral da conversa** (ficha do contato + card): fica fixo à direita a partir de 1360 px; abaixo disso abre como painel deslizante (07-panel-reveal) pelo botão "Ficha e card". Com 340 px de lista, a conversa e o painel não cabem juntos em telas menores sem espremer as bolhas.
25. **Abas da Caixa**: todas, minhas, não atribuídas, aguardando e resolvidas. "Aguardando" é a quinta aba porque o cartão "Aguardando humano" do Painel abre essa lista (decisão 4). A contagem aparece em todas menos em "resolvidas", que só cresce.
26. **Fora da v1**: "Respostas rápidas" e o sino de notificações que aparecem no layout da Caixa não estão na SPEC v1; ficaram de fora. Mensagem nova avisa pelo selo da navegação, pelo título da aba e pelo som (decisão 17).
27. **"Criar agendamento"** no painel lateral (quando a Ana passou o bastão com pedido de agendamento ou o card está em pré-reserva) leva a `/agenda?novo=1&contactId&dealId`, que abre o formulário já preenchido.
28. **Nova conversa** pela Caixa: escolhe um contato existente e chama `POST /api/org/contacts/:id/conversations` (devolve a conversa existente, se houver); para número novo, o atalho "Cadastrar contato" abre `/contatos?novo=1`.
29. **Caixa e Funil ocupam a altura da tela** (sem rolagem da página): cada coluna rola por conta própria, e o compositor fica sempre visível no rodapé da conversa, inclusive com o teclado do celular aberto (`interactive-widget=resizes-content`).
30. **Bolha enviada aparece na hora**: a resposta do `POST …/messages` entra direto no cache com `status: "enviando"`; os eventos `message.updated` trazem enviada → entregue → lida (ou falhou).
31. **Gancho de teste do modo mock**: com `VITE_MOCKS=1` existe `window.__nexoMock.receive(conversationId?, text?)`, que simula uma mensagem do contato (o mesmo que acontece sozinho a cada ~40 s). Não existe no build de produção.
32. **Funil na URL**: `/funil?pipelineId&stageId&assignedTo&tag&q&from&to`. `assignedTo` aceita id, `me` ou `none` (como a API); `from`/`to` são dias (`YYYY-MM-DD`, fim inclusivo) do filtro "Criado" e viram ISO com fim exclusivo em `GET /api/org/deals`, que filtra por data de criação do card. Trocar filtro substitui a entrada do histórico.
33. **Colunas do kanban**: etapas abertas e de ganho são colunas, na ordem; as etapas de perda (no RA-15: Não compareceu e Inativo) ficam empilhadas numa coluna lateral mais estreita, como no layout. Cada coluna mostra contagem e soma dos valores (a soma some quando nenhum card tem valor).
34. **Arrastar só com mouse ou caneta.** No toque, as colunas rolam na horizontal (uma por vez, com encaixe) e o card muda de etapa pelo botão "Mover card" (SPEC: "Celular: colunas roláveis na horizontal, mover por menu"). O mesmo botão é o caminho pelo teclado e leva também para outro funil (escolhe funil e etapa), como pede a SPEC F5.
35. **Mover é otimista**: o card troca de coluna na hora e volta, com aviso, se o `PATCH` falhar. Funil só leitura (acima do limite do plano) mostra o aviso, não deixa arrastar nem criar card.
36. **Filtro "Unidade"** do layout ficou de fora: a SPEC F5 pede responsável, tag, etapa e período, e unidade é um campo do card (aparece na segunda linha). Filtro de etapa mostra só a coluna escolhida, que é o destino dos números do Painel.
37. **"Campos escolhidos pelo admin"** dependem dos campos personalizados (v1.1). Na v1 o card mostra os campos da IA: procedimento · unidade, temperatura (ponto colorido, com a legenda do layout) e o pedido de pré-reserva com o atalho "criar agendamento".
38. **Selo do card** (um por card, por prioridade): Handoff → destino, Ana atendendo, próximo agendamento ("Qui 3 · 14:00"), não lidas, origem Ana. Depois vêm até duas tags e "+n".
39. **Clique no card** abre a conversa (`/caixa/:conversationId`); card sem conversa abre a ficha do contato.
40. **Modo mock sem persistência**: o banco simulado vive na memória da aba e volta ao seed ao recarregar. Por isso o teste do PLANO "a coluna destino mostra o card após recarregar" virou "sai do Funil e volta" (a tela busca de novo e o card continua na etapa nova).
41. **Filtros da lista de contatos** `GET /api/org/contacts/facets`: tags e origens em uso, com contagem, para montar os menus de Tag e Origem sem baixar todos os contatos. Etapa usa `GET /api/org/pipelines` (agrupada por funil quando há mais de um).
42. **Lista de contatos** pagina com "Mostrar mais" (aumenta `limit` de 50 em 50, `total` vem da API). Na URL: `/contatos?q&tag&stageId&origin&from&to&novo`; `from`/`to` (vindo do Painel) aparece como o filtro "Criados: 1 nov a 30 nov", que se tira no ×.
43. **Ficha do contato**: três colunas a partir de 1280 px (dados · linha do tempo · card, agenda e conversa, como no layout); duas colunas até 768 px; uma coluna no celular, nessa ordem: dados, card/agenda/conversa, linha do tempo. O pedido de agendamento da Ana aparece só no cartão "Agendamentos" (na Caixa ele fica no card).
44. **Abas da linha do tempo** usam `?type=`: Tudo; Mensagens = `mensagem`; Etapas = `etapa,handoff`; Agendamentos = `agendamento`; Edições = `edicao,atribuicao,sistema`.
45. **"Adicionar observação"** leva ao campo Observações (decisão 18). O botão "Mais ações" do layout ficou de fora: a SPEC não define ações para ele.
46. **Cadastro manual**: telefone repetido devolve `409 { error: "duplicate", existingId }` e o diálogo oferece "Abrir a ficha desse contato"; erros `422 { error: "validation", issues: [{ path, message }] }` aparecem embaixo do campo (nome, telefone, e-mail); os de campo sem mensagem própria (origem, observações, tags) e os erros do servidor aparecem como erro geral no diálogo. Depois de salvar, a ficha abre; "Iniciar conversa" chama `POST /api/org/contacts/:id/conversations` e vai para a Caixa.
47. **Agenda na URL**: `/agenda?view=dia|semana|mes|lista&date&from&to&status&professionalId&locationId`. Sem `view`, a tela abre na semana (no dia abaixo de 768 px); com `from`/`to` (links do Painel), abre na lista desse período. As setas andam um dia, uma semana, um mês ou o tamanho do período da lista; "Hoje" limpa `date`/`from`/`to`.
48. **Vista em lista**: a SPEC pede dia/semana/mês; a lista existe a mais porque os números do Painel apontam para períodos (decisão 20) e um período de 30 dias não cabe numa grade. Ela mostra só agendamentos; os blocos do Google aparecem nas grades, onde importam para ver horário livre.
49. **Vista de dia** busca a semana inteira e mostra no topo uma faixa com os sete dias e quantos agendamentos cada um tem (toque no dia para ir até ele); a grade mostra só o dia escolhido.
50. **Grade**: horas do primeiro horário de abertura ao último fechamento das unidades (8h–19h sem unidade), esticando para caber agendamentos fora disso; horários fechados ficam sombreados (da unidade filtrada ou, sem filtro, de todas). Itens que se sobrepõem dividem a largura; na semana, com sobreposição, o bloco mostra só o primeiro nome e a hora (o resto vai no rótulo e na dica). Clique num horário vazio abre o formulário com dia e hora (meia em meia hora); pelo teclado, o botão "Novo agendamento".
51. **Cores dos estados** seguem o layout Agenda (confirmado verde com filete, pré-reserva tracejado laranja, realizado cinza, não compareceu vermelho). O layout não tinha cor para cancelado: ficou branco tracejado com o nome riscado. Na Agenda o selo do estado usa as mesmas cores da grade.
52. **Formulário de agendamento** (criar e editar): contato, data, hora, duração (15 min a 4 h), quem atende, unidade, procedimento ou assunto, observação e estado. Vindo de `?novo=1&contactId&dealId` (conversa, card, ficha), o contato já vem escolhido e o pedido da Ana (`fields.pre_reserva` do card, ou `ai.preReserva` do contato) aparece num aviso e sugere dia (próximo dia da semana citado), hora (manhã 9h, tarde 14h, noite 18h ou a hora escrita) e unidade; o procedimento vem de `fields.procedimento`/`ai.procedimento` e o estado começa em pré-reserva. O pedido sai da URL ao abrir, para recarregar não reabrir o formulário.
53. **Fora do horário**: a tela não bloqueia; com `409 fora_do_horario` mostra o horário da unidade naquele dia e troca os botões por "Ajustar horário" e "Agendar mesmo assim" (reenvia com `confirmOutsideHours: true`). Mudar data, hora, duração ou unidade tira o aviso. Na edição, o `PATCH` leva só os campos alterados, então mudar só o estado não repete o aviso.
54. **Estado do sync** aparece no formulário de edição (no Google de X · enviando · não chegou ao Google: motivo · profissional sem Google) e, na grade e na lista, um ícone quando está enviando ou com erro. O rodapé da Agenda mostra o horário das unidades e o estado do Google de quem está logado, com atalho para Configurações › Minha conta.
55. **Profissional** = qualquer membro ativo da organização (a SPEC diz "profissional (usuário)"); o formulário não escolhe ninguém sozinho, a não ser que a Agenda esteja filtrada por um profissional.
56. **Relatórios** usa o mesmo `GET /api/org/dashboard` e o mesmo filtro do Painel (período, funil, unidade na URL). Mostra os oito cartões (os dois tempos de resposta levam à Caixa, como no layout), a tabela do funil (entradas com barra, conversão sobre a etapa anterior, saídas, cards agora e tempo médio; etapas de perda em "Fora do fluxo"), novos contatos por dia, mensagens por semana Ana × equipe (com "Ver como tabela"), agendamentos por estado e por unidade (a SPEC pede "por unidade"). A nota "Origem dos leads e atendimento por membro entram na v1.1" do layout ficou de fora: o PLANO proíbe espaço reservado para v1.1.
57. **Mensagens por semana**, não por dia como no layout: o contrato do PLANO é `messagesByAuthorWeekly` (decisão herdada do Painel). As barras de agendamento por estado usam as cores da grade da Agenda (no Painel também).
58. **Configurações** em `/configuracoes/{time|funis|conexoes|agenda|minha-conta|organizacao|agentes}`: sub-navegação à esquerda no computador e em pílulas roláveis abaixo de 1024 px. `/configuracoes` abre Time (admin) ou Minha conta (usuário). Quem não é admin vê só "Minha conta e Google"; aberta pela URL, qualquer outra seção mostra "Só quem é admin muda esta configuração". O selo "Plano X" no topo é só leitura. Os itens "Superadmin" e "Plano da organização" do layout não viraram seções: o plano fica em Organização (SPEC: "Organização (nome, logo, fuso; plano atual só leitura)") e o superadmin tem área própria (`/superadmin`).
59. **Limite do plano checado antes da API**: "Novo pipeline", "Convidar pessoa", "Reativar", "Desarquivar", "Adicionar etapa" e "Novo agente" ficam sempre visíveis e comparam com `organization.limits` usando `requiredPlanFor`; passou do limite → abre "Disponível no plano X" sem chamar a API. O `403 plan_limit` da API continua tratado do mesmo jeito. No plano mais alto (não há plano acima) vira um aviso curto, ex.: "O plano Premium comporta até 10 pessoas".
60. **Funis**: `/configuracoes/funis?pipelineId=`. Lista à esquerda ("{n} de {limite} pipelines do plano X" ou "ilimitados", selos padrão · movido pela Ana · só leitura, etapas · cards) e editor à direita: nome ("Renomear"), "Pipeline padrão" (ligar em um desliga nos outros; o padrão não se desliga) e "Criar card automaticamente em nova conversa" (vale enquanto for o padrão). Etapas: alça de arrastar (mouse, toque ou teclado: espaço, setas, espaço; com anúncios em português), cor, nome, chave técnica (segue o nome numa etapa nova; travada nas etapas usadas por agente), tipo, inicial (só etapa em andamento) e apagar. Tudo vai junto em "Salvar etapas" (`PUT` com a lista completa, na ordem); "Descartar" volta ao salvo. Etapa nova entra antes das etapas de perda. `409 stage_has_deals` e `stage_in_use` viram mensagem com o nome da etapa.
61. **Arquivar pipeline** pede confirmação; o padrão não arquiva (a tela avisa para escolher outro padrão antes, o mesmo texto do `409 default_pipeline`). Os arquivados ficam num acordeão dentro do cartão de Funis, com "Desarquivar". Pipeline só leitura (acima do limite) mostra o editor desabilitado com o motivo e pode ser arquivado, para liberar vaga.
62. **Conexões**: o admin conecta os números que a I.Ara vinculou (a SPEC e o PLANO não dão ao admin criar instância; a nota da tela diz para falar com a I.Ara). "Conectar" (ou "Ver QR code", se já está conectando) abre o QR, que se renova até `connected` e então mostra "WhatsApp conectado". Enquanto um número que já funcionou não está `connected`, a faixa fixa avisa o time: "WhatsApp desconectado" ou, em `connecting`, "aguardando a leitura do QR code" (o admin vê "Reconectar" ou "Ver QR code"). O "Desconectar" do layout ficou de fora: não há rota no contrato.
63. **Agenda e unidades**: uma unidade por acordeão (o resumo do horário no título), com nome, endereço e horário por dia (interruptor aberta/fechada e até três intervalos). A tela confere hora preenchida, fim depois do início e intervalos sem sobreposição antes de salvar. "Nova unidade" pede nome e endereço e cria aberta de segunda a sexta, das 9h às 18h. `409 location_in_use` vira aviso para mudar ou cancelar os agendamentos da unidade antes.
64. **Minha conta e Google**: perfil e "Sair da conta" (trocar a senha é pelo "Esqueci minha senha": não há rota de troca com a sessão aberta). "Conectar Google Calendar" avisa antes sobre a tela "app não verificado" (Avançado → Acessar), chama `GET /api/org/google/connect` e segue a URL: absoluta com `location.assign`, relativa (modo mock) pelo roteador, para não perder o banco em memória. Na volta, `?google=conectado` mostra "Google Calendar conectado." e sai da URL; qualquer outro valor de `google` mostra "Não deu para conectar o Google". Conectado: e-mail, última sincronização ou erro, agenda que recebe os agendamentos e "Desconectar Google" com confirmação.
65. **Organização**: nome e fuso (os 15 fusos do Brasil), logo PNG/JPG/SVG/WebP de até 1 MB (conferido na tela antes de enviar; aparece no topo do menu) e o cartão "Plano: X", só leitura: pessoas (ativas e convites), números de WhatsApp e pipelines ativos com barra de uso (sem barra quando não há limite), etapas por pipeline, API de agentes, módulo de IA e "Para mudar o plano, fale com a I.Ara." Nenhum preço.
66. **Agentes**: só leitura para o admin. Cada agente mostra pipeline, estado, último evento ou erro, o mapa `status_funil → etapa` (com o nome da etapa) e as chaves pelo prefixo, com as revogadas riscadas. "Novo agente" no Essencial abre o aviso do plano; nos planos com API explica que a I.Ara cria o agente e entrega a chave (quem cria é o superadmin, `POST /api/superadmin/organizations/:id/agents`).
67. **Acordeão fechado** sai também da ordem do Tab e do leitor de tela (`inert` no painel e `visibility: hidden` no fim da animação de recolher).
68. **Superadmin** em `/superadmin/organizacoes`, `/superadmin/organizacoes/:id` e `/superadmin/saude`, com abas "Organizações · Saúde" no topo. Só o superadmin entra (os outros voltam para `/`); o superadmin sem organização ativa cai em `/superadmin/organizacoes` ao abrir qualquer tela da organização.
69. **Lista de organizações**: nome, endereço (slug), plano, pessoas, WhatsApp (estado e número, ou "Sem número"), último evento, erros nas últimas 24 h (link para Saúde) e "Entrar como". Organização com WhatsApp fora do ar (desconectado ou conectando) ganha filete vermelho e entra na contagem do subtítulo ("com WhatsApp fora do ar"). "Nova organização" pede nome, endereço (preenchido a partir do nome, editável), e-mail do admin, fuso e plano; cada plano mostra o que comporta (pessoas, números, pipelines, API), sem preço. `409 slug_taken` aparece embaixo do campo Endereço.
70. **"Entrar como"** chama `POST .../enter`, limpa o cache das telas da organização anterior, busca o `/api/me` de novo e abre o Painel da organização, com o aviso "Você entrou em X. Tudo fica registrado com o seu nome." O nome da organização aparece no topo do menu, como para o admin.
71. **`OrgDetail.pipelines`** (só os ativos, com as etapas na ordem) foi acrescentado ao contrato: o diálogo "Novo agente" precisa escolher o funil e montar o mapa `status_funil → etapa` com as etapas reais dessa organização, e o superadmin não tem `GET /api/org/pipelines` de outra organização.
72. **Plano e limites** (página da organização): trocar o plano e "Ajustar limites desta organização" (acordeão com os quatro limites numéricos, vazio = segue o plano, e API de agentes/módulo de IA em "segue o plano · liberado · bloqueado") vão juntos em "Salvar plano" (`PATCH { plan, limitOverrides }`). As barras de uso mostram o efeito já com os ajustes. Rebaixar não apaga nada (texto da SPEC no cartão).
73. **Agentes e chaves**: "Novo agente" pede nome (Ana por padrão), funil, mapa `status_funil → etapa` (começa com uma linha por etapa do funil, chave = chave da etapa) e mapa de campos (`procedimento`, `unidade`, `temperatura`, `pre_reserva` por padrão). Ao criar, a tela já gera a primeira chave e a mostra. A chave completa aparece uma vez só, num diálogo com "Copiar chave" e "Já guardei"; depois, só o prefixo. "Revogar" pede confirmação. Sem API de agentes no plano, "Novo agente" abre "Disponível no plano X" antes da API (decisão 59).
74. **"Vincular número"**: o rádio "Como conectar" escolhe o provedor: "Uazapi (recomendado)" (padrão), "Evolution (servidor próprio)" e "API oficial da Meta" (desabilitada, "Em breve"). Na Uazapi, "Nome da conexão" e "Criar conexão"; "Já tenho a instância" mostra "Token da instância" (`type="password"`, `autoComplete="off"`) e troca o botão para "Vincular instância". Na Evolution, nome da instância e o modo, "Instância que já existe" (`link`) ou "Criar instância nova" (`create`), como antes. O token sai do campo ao enviar, ao trocar de provedor e ao fechar o diálogo, e nenhuma resposta o devolve. Passou do limite de números do plano → aviso do plano antes da API (e `403 plan_limit` tratado igual). A conexão nova aparece em Conexões de WhatsApp com o chip do provedor ("Uazapi", "Evolution" ou "API oficial", em `Connection.provider`); quem lê o QR é o admin em Configurações › Conexões, igual nos dois provedores.
75. **Saúde** (atualiza a cada 30 s): "Eventos com erro" (origem Evolution, Uazapi ou API de agentes, evento, organização, instância ou agente, erro e quando chegou), cada um com "Reprocessar"; reprocessado sem erro, sai da lista. Embaixo, as conexões de WhatsApp de todas as organizações (fora do ar primeiro) e as contas Google com o último erro de sincronização.
