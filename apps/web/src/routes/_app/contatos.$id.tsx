import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { CalendarPlus, MessageSquare, NotebookPen, UserX } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Avatar } from "../../components/avatar.tsx";
import { Timeline } from "../../components/contatos/timeline.tsx";
import {
  BlurField,
  CardHead,
  capitalize,
  DealCard,
  TEMPERATURES,
  useSaveState,
} from "../../components/deal-panel.tsx";
import { EmptyState, ErrorState, errorMessage } from "../../components/states.tsx";
import { TagEditor } from "../../components/tag-editor.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Textarea } from "../../components/ui/input.tsx";
import { SkeletonLines } from "../../components/ui/reveal.tsx";
import { SlidingTabs } from "../../components/ui/tabs.tsx";
import { toast } from "../../components/ui/toast.tsx";
import { STATUS_CHIP, STATUS_LABEL } from "../../features/agenda/status.ts";
import { useSession } from "../../features/auth/api.ts";
import {
  useContact,
  useStartConversation,
  useTimeline,
  useUpdateContact,
} from "../../features/contacts/api.ts";
import type { ContactDetail, TimelineType } from "../../features/contacts/types.ts";
import { CONTACT_LOCK_HINT, useContactLocked } from "../../features/deals/permissions.ts";
import { useNow } from "../../hooks/use-now.ts";
import { isApiError } from "../../lib/api.ts";
import {
  formatAgo,
  formatDayMonth,
  formatPhone,
  formatTime,
  formatWeekdayShort,
} from "../../lib/format.ts";

export const Route = createFileRoute("/_app/contatos/$id")({
  component: ContactPage,
});

type TlTab = "tudo" | "mensagens" | "etapas" | "agendamentos" | "edicoes";
const TL_TABS: { value: TlTab; label: string; types: TimelineType[] }[] = [
  { value: "tudo", label: "Tudo", types: [] },
  { value: "mensagens", label: "Mensagens", types: ["mensagem"] },
  { value: "etapas", label: "Etapas", types: ["etapa", "handoff"] },
  { value: "agendamentos", label: "Agendamentos", types: ["agendamento"] },
  { value: "edicoes", label: "Edições", types: ["edicao", "atribuicao", "sistema"] },
];

/** "Qui 3 dez · 09:41" */
function whenLabel(iso: string) {
  return `${capitalize(formatWeekdayShort(iso))} ${formatDayMonth(iso)} · ${formatTime(iso)}`;
}

function ConversationButton({
  contact,
  primary = false,
}: {
  contact: ContactDetail;
  primary?: boolean;
}) {
  const start = useStartConversation();
  const navigate = useNavigate();
  if (contact.conversation)
    return (
      <Button asChild variant={primary ? "primary" : undefined}>
        <Link to="/caixa/$id" params={{ id: contact.conversation.id }}>
          <MessageSquare aria-hidden="true" />
          Abrir conversa
        </Link>
      </Button>
    );
  return (
    <Button
      variant={primary ? "primary" : undefined}
      disabled={start.isPending}
      onClick={() =>
        start.mutate(contact.id, {
          onSuccess: (c) => void navigate({ to: "/caixa/$id", params: { id: c.id } }),
          onError: (e) => toast.error(errorMessage(e)),
        })
      }
    >
      <MessageSquare aria-hidden="true" />
      Iniciar conversa
    </Button>
  );
}

function AboutCard({
  contact,
  notesRef,
}: {
  contact: ContactDetail;
  notesRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const update = useUpdateContact();
  const locked = useContactLocked(contact);
  const [state, setState] = useSaveState();
  const notesId = useId();
  const [notes, setNotes] = useState(contact.notes ?? "");
  useEffect(() => setNotes(contact.notes ?? ""), [contact.notes]);
  const save = (patch: Omit<Parameters<typeof update.mutate>[0], "id">) => {
    setState("Salvando…");
    update.mutate(
      { id: contact.id, ...patch },
      {
        onSuccess: () => setState("Salvo"),
        onError: (e) => {
          setState("");
          toast.error(errorMessage(e));
        },
      },
    );
  };
  const optIn = contact.ai?.optInFollowup ?? contact.optIn;
  return (
    <section className="card panel-card" aria-label="Sobre">
      <CardHead title="Sobre" state={state} />
      {locked ? (
        <p className="muted" role="note" style={{ fontSize: 12 }}>
          {CONTACT_LOCK_HINT}
        </p>
      ) : null}
      <BlurField
        label="Nome"
        value={contact.name}
        disabled={locked}
        validate={(name) => (name ? null : "Informe o nome.")}
        onSave={(name) => save({ name })}
      />
      <BlurField
        label="E-mail"
        type="email"
        inputMode="email"
        value={contact.email ?? ""}
        placeholder="nome@exemplo.com"
        disabled={locked}
        onSave={(email) => save({ email: email || null })}
      />
      <BlurField
        label="Origem"
        value={contact.origin ?? ""}
        placeholder="Instagram, indicação…"
        disabled={locked}
        onSave={(origin) => save({ origin: origin || null })}
      />
      <dl className="ficha-dl">
        <div>
          <dt>Primeiro contato</dt>
          <dd className="num">{whenLabel(contact.createdAt)}</dd>
        </div>
        <div>
          <dt>Opt-in de follow-up</dt>
          <dd>
            {optIn === null || optIn === undefined
              ? "Não informado"
              : optIn
                ? `Aceitou${contact.ai?.optInFollowup ? " (pela Ana)" : ""}`
                : "Recusou"}
          </dd>
        </div>
      </dl>
      <div className="field">
        <label className="field-label" htmlFor={notesId}>
          Observações
        </label>
        <Textarea
          ref={notesRef}
          id={notesId}
          rows={3}
          value={notes}
          placeholder="Algo que a equipe precisa saber"
          disabled={locked}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => {
            if (notes.trim() !== (contact.notes ?? "").trim())
              save({ notes: notes.trim() || null });
          }}
        />
      </div>
    </section>
  );
}

function AnaCard({ contact, now }: { contact: ContactDetail; now: number }) {
  const ai = contact.ai;
  if (!ai) return null;
  const temp = TEMPERATURES.find((t) => t.value === ai.temperatura);
  return (
    <section className="card card--ai panel-card" aria-label="Identificado pela Ana">
      <div className="panel-card-head">
        <span className="label">Identificado pela Ana</span>
        <span className="chip chip-ana">IA</span>
      </div>
      <dl className="ficha-dl ficha-dl--2">
        <div>
          <dt>Procedimento</dt>
          <dd>{ai.procedimento ?? "—"}</dd>
        </div>
        <div>
          <dt>Unidade</dt>
          <dd>{ai.unidade ?? "—"}</dd>
        </div>
        <div>
          <dt>Temperatura</dt>
          <dd className="ficha-temp">
            {temp ? (
              <>
                <span className="temp" style={{ background: temp.color }} aria-hidden="true" />
                {temp.label}
              </>
            ) : (
              "—"
            )}
          </dd>
        </div>
        <div>
          <dt>Status (RA-15)</dt>
          <dd className="mono">{ai.statusFunil ?? "—"}</dd>
        </div>
        <div className="ficha-dl-span">
          <dt>Handoff</dt>
          <dd>
            {ai.handoff?.active ? (
              <span className="chip chip-hand">
                {[ai.handoff.to, ai.handoff.reason].filter(Boolean).join(" · ") || "Ativo"}
              </span>
            ) : (
              "Sem handoff"
            )}
          </dd>
        </div>
        {ai.preReserva ? (
          <div className="ficha-dl-span">
            <dt>Pedido de agendamento</dt>
            <dd>“{ai.preReserva}”</dd>
          </div>
        ) : null}
      </dl>
      <span className="muted ficha-foot">
        Atualizado pela Ana {formatAgo(ai.updatedAt, now)} · somente leitura
      </span>
    </section>
  );
}

function AppointmentsCard({ contact, now }: { contact: ContactDetail; now: number }) {
  const list = [...contact.appointments].sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  const upcoming = list.some(
    (a) =>
      Date.parse(a.startsAt) > now && a.status !== "cancelado" && a.status !== "nao_compareceu",
  );
  const pedido = contact.ai?.preReserva && !upcoming ? contact.ai.preReserva : null;
  return (
    <section className="card panel-card" aria-label="Agendamentos">
      <CardHead
        title="Agendamentos"
        action={
          <Link
            to="/agenda"
            search={{ view: "lista", contactId: contact.id }}
            className="link link--sm"
          >
            Agenda
          </Link>
        }
      />
      {pedido ? (
        <div className="ficha-pedido">
          <span className="chip chip-hand">Pedido pela Ana</span>
          <p>“{pedido}”</p>
          <Button asChild variant="primary">
            <Link
              to="/agenda"
              search={{ novo: true, contactId: contact.id, dealId: contact.deal?.id }}
            >
              <CalendarPlus aria-hidden="true" />
              Criar agendamento
            </Link>
          </Button>
        </div>
      ) : null}
      {list.length ? (
        <ul className="ficha-appts">
          {list.map((a) => (
            <li key={a.id} className="ficha-appt">
              <div className="ficha-appt-when">
                <strong className="num">{whenLabel(a.startsAt)}</strong>
                <span className={STATUS_CHIP[a.status]}>{STATUS_LABEL[a.status]}</span>
              </div>
              <span className="muted">
                {a.subject} · {a.location.name} · {a.professional.name}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted" style={{ fontSize: 13 }}>
          Nenhum agendamento.
        </p>
      )}
    </section>
  );
}

function ConversationCard({ contact, now }: { contact: ContactDetail; now: number }) {
  const conv = contact.conversation;
  return (
    <section className="card panel-card" aria-label="Conversa">
      <CardHead title="Conversa" />
      {conv ? (
        <>
          <div className="ficha-conv">
            <span
              className="dot"
              style={{
                background: conv.status === "aberta" ? "var(--accent)" : "var(--line-hover)",
              }}
              aria-hidden="true"
            />
            <span>
              {conv.status === "aberta" ? "Aberta" : "Resolvida"}
              {conv.assignedTo ? ` · atribuída a ${conv.assignedTo.name}` : " · sem responsável"}
            </span>
          </div>
          {conv.lastMessageAt ? (
            <p className="muted ficha-last">
              Última mensagem {formatAgo(conv.lastMessageAt, now)}
              {conv.lastMessageText ? `: “${conv.lastMessageText}”` : ""}
            </p>
          ) : null}
        </>
      ) : (
        <p className="muted" style={{ fontSize: 13 }}>
          Nenhuma conversa ainda.
        </p>
      )}
      <ConversationButton contact={contact} />
    </section>
  );
}

function ContactSheet({ contact }: { contact: ContactDetail }) {
  const session = useSession();
  const now = useNow();
  const update = useUpdateContact();
  const contactLocked = useContactLocked(contact);
  const [tab, setTab] = useState<TlTab>("tudo");
  const types = TL_TABS.find((t) => t.value === tab)?.types ?? [];
  const tl = useTimeline(contact.id, types);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  return (
    <div className="ficha">
      <header className="ficha-head">
        <nav aria-label="Caminho" className="crumbs">
          <Link to="/contatos" className="link">
            Contatos
          </Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page" className="ellipsis">
            {contact.name}
          </span>
        </nav>
        <div className="ficha-actions">
          <ConversationButton contact={contact} />
          <Button asChild variant="primary">
            <Link
              to="/agenda"
              search={{ novo: true, contactId: contact.id, dealId: contact.deal?.id }}
            >
              <CalendarPlus aria-hidden="true" />
              Agendar
            </Link>
          </Button>
        </div>
      </header>
      <div className="ficha-grid">
        <aside className="ficha-col ficha-data" aria-label="Dados do contato">
          <div className="ficha-id">
            <Avatar name={contact.name} size={52} tone="warn" />
            <div style={{ minWidth: 0 }}>
              <h1 className="page-title ficha-name">{contact.name}</h1>
              <div className="mono muted">{formatPhone(contact.phone)}</div>
            </div>
          </div>
          <TagEditor
            tags={contact.tags}
            disabled={contactLocked}
            onChange={(tags) =>
              update.mutate(
                { id: contact.id, tags },
                { onError: (e) => toast.error(errorMessage(e)) },
              )
            }
          />
          <AboutCard contact={contact} notesRef={notesRef} />
          <AnaCard contact={contact} now={now} />
        </aside>

        <section className="ficha-col ficha-main" aria-label="Linha do tempo">
          <div className="ficha-tl-head">
            <SlidingTabs<TlTab>
              label="Filtrar linha do tempo"
              value={tab}
              onChange={setTab}
              items={TL_TABS.map((t) => ({ value: t.value, label: t.label }))}
            />
            <Button
              size="sm"
              onClick={() => {
                notesRef.current?.focus();
                notesRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
              }}
            >
              <NotebookPen aria-hidden="true" />
              Adicionar observação
            </Button>
          </div>
          {tl.isLoading ? (
            <SkeletonLines rows={6} />
          ) : tl.isError ? (
            <ErrorState error={tl.error} onRetry={() => void tl.refetch()} />
          ) : tl.data?.length ? (
            <Timeline
              events={tl.data}
              contactName={contact.name}
              meId={session.user.id}
              now={now}
            />
          ) : (
            <p className="muted" style={{ fontSize: 13, padding: "8px 0" }}>
              Nada registrado aqui ainda.
            </p>
          )}
        </section>

        <aside className="ficha-col ficha-extra" aria-label="Card, agenda e conversa">
          <DealCard dealId={contact.deal?.id ?? null} contact={contact} showRequest={false} />
          <AppointmentsCard contact={contact} now={now} />
          <ConversationCard contact={contact} now={now} />
        </aside>
      </div>
    </div>
  );
}

function ContactPage() {
  const { id } = Route.useParams();
  const contact = useContact(id);
  if (contact.isLoading)
    return (
      <div className="page-body" role="status" aria-label="Carregando contato">
        <SkeletonLines rows={8} height={18} />
      </div>
    );
  if (contact.isError) {
    if (isApiError(contact.error) && contact.error.status === 404)
      return (
        <EmptyState
          icon={UserX}
          title="Contato não encontrado"
          text="Ele pode ter sido apagado ou o link está errado."
          action={
            <Button asChild>
              <Link to="/contatos">Ver contatos</Link>
            </Button>
          }
        />
      );
    return <ErrorState error={contact.error} onRetry={() => void contact.refetch()} />;
  }
  if (!contact.data) return null;
  return <ContactSheet contact={contact.data} />;
}
