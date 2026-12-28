import { Link } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { useContact, useTimeline, useUpdateContact } from "../../features/contacts/api.ts";
import { editedFields } from "../../features/contacts/labels.ts";
import type { ContactDetail, TimelineEvent } from "../../features/contacts/types.ts";
import type { ConversationDetail } from "../../features/conversations/types.ts";
import { CONTACT_LOCK_HINT, useContactLocked } from "../../features/deals/permissions.ts";
import { dayKey, formatDayMonth, formatPhone, formatTime } from "../../lib/format.ts";
import { BlurField, CardHead, DealCard, useSaveState } from "../deal-panel.tsx";
import { errorMessage } from "../states.tsx";
import { TagEditor } from "../tag-editor.tsx";
import { Textarea } from "../ui/input.tsx";
import { SkeletonLines } from "../ui/reveal.tsx";
import { toast } from "../ui/toast.tsx";

/** Ficha do contato e card do funil, editáveis sem sair da conversa (PLANO Task 18). */
export function SidePanel({ conversation }: { conversation: ConversationDetail }) {
  const contact = useContact(conversation.contact.id);
  return (
    <div className="side-panel">
      {contact.data ? (
        <>
          <ContactCard contact={contact.data} />
          <DealCard
            dealId={conversation.deal?.id ?? contact.data.deal?.id ?? null}
            contact={contact.data}
            handoff={conversation.handoff}
          />
          <MiniTimeline contactId={contact.data.id} />
        </>
      ) : (
        <div className="card panel-card">
          <SkeletonLines rows={6} />
        </div>
      )}
    </div>
  );
}

function ContactCard({ contact }: { contact: ContactDetail }) {
  const update = useUpdateContact();
  const locked = useContactLocked(contact);
  const [state, setState] = useSaveState();
  const notesId = useId();
  const [notes, setNotes] = useState(contact.notes ?? "");
  useEffect(() => setNotes(contact.notes ?? ""), [contact.notes]);
  const save = (patch: Parameters<typeof update.mutate>[0]) => {
    setState("Salvando…");
    update.mutate(patch, {
      onSuccess: () => setState("Salvo"),
      onError: (e) => {
        setState("");
        toast.error(errorMessage(e));
      },
    });
  };
  return (
    <section className="card panel-card" aria-label="Contato">
      <CardHead
        title="Contato"
        state={state}
        action={
          <Link to="/contatos/$id" params={{ id: contact.id }} className="link link--sm">
            Abrir ficha
          </Link>
        }
      />
      {locked ? (
        <p className="muted" role="note" style={{ fontSize: 12 }}>
          {CONTACT_LOCK_HINT}
        </p>
      ) : null}
      <div className="panel-grid panel-grid--one">
        <BlurField
          label="Nome"
          value={contact.name}
          disabled={locked}
          validate={(name) => (name ? null : "Informe o nome.")}
          onSave={(name) => save({ id: contact.id, name })}
        />
        <div className="field">
          <span className="field-label">Telefone</span>
          <span className="mono panel-static">{formatPhone(contact.phone)}</span>
        </div>
        <BlurField
          label="E-mail"
          type="email"
          inputMode="email"
          value={contact.email ?? ""}
          placeholder="nome@exemplo.com"
          disabled={locked}
          onSave={(email) => save({ id: contact.id, email: email || null })}
        />
        <BlurField
          label="Origem"
          value={contact.origin ?? ""}
          placeholder="Instagram, indicação…"
          disabled={locked}
          onSave={(origin) => save({ id: contact.id, origin: origin || null })}
        />
      </div>
      <TagEditor
        tags={contact.tags}
        disabled={locked}
        onChange={(tags) => save({ id: contact.id, tags })}
      />
      <div className="field">
        <label className="field-label" htmlFor={notesId}>
          Observações
        </label>
        <Textarea
          id={notesId}
          rows={2}
          value={notes}
          placeholder="Algo que a equipe precisa saber"
          disabled={locked}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => {
            if (notes.trim() !== (contact.notes ?? "").trim())
              save({ id: contact.id, notes: notes.trim() || null });
          }}
        />
      </div>
    </section>
  );
}

function describe(e: TimelineEvent): string {
  switch (e.type) {
    case "mensagem":
      return `${e.data.count} mensagens na conversa`;
    case "etapa":
      return e.data.from
        ? `moveu de ${e.data.from.name} para ${e.data.to.name}`
        : `criou o card em ${e.data.to.name}`;
    case "handoff":
      return e.data.active
        ? `passou o bastão${e.data.to ? ` para ${e.data.to}` : ""}${e.data.reason ? ` · ${e.data.reason}` : ""}`
        : "encerrou o bastão";
    case "agendamento":
      return `${e.data.action === "criado" ? "agendou" : e.data.action === "cancelado" ? "cancelou" : "alterou"} ${e.data.subject} · ${formatDayMonth(e.data.startsAt)} ${formatTime(e.data.startsAt)}`;
    case "atribuicao":
      return e.data.to ? `atribuiu a ${e.data.to.name}` : "tirou a atribuição";
    case "edicao":
      return `editou ${editedFields(e.data.fields)}`;
    case "sistema":
      return e.data.text;
  }
}

function who(e: TimelineEvent): string {
  if (e.author.type === "user" || e.author.type === "agent") return e.author.name;
  if (e.author.type === "contact") return "Contato";
  return "Sistema";
}

function MiniTimeline({ contactId }: { contactId: string }) {
  const tl = useTimeline(contactId);
  const items = (tl.data ?? []).filter((e) => e.type !== "mensagem").slice(0, 5);
  const today = dayKey(Date.now());
  return (
    <section className="card panel-card" aria-label="Linha do tempo">
      <CardHead
        title="Linha do tempo"
        action={
          <Link to="/contatos/$id" params={{ id: contactId }} className="link link--sm">
            Ver tudo
          </Link>
        }
      />
      {tl.isLoading ? (
        <SkeletonLines rows={3} />
      ) : items.length ? (
        <ol className="mini-tl">
          {items.map((e) => (
            <li key={e.id} className="mini-tl-item">
              <span className="muted num mini-tl-time">
                {dayKey(e.occurredAt) === today
                  ? formatTime(e.occurredAt)
                  : formatDayMonth(e.occurredAt)}
              </span>
              <span>
                <strong className="panel-strong">{who(e)}</strong> {describe(e)}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted" style={{ fontSize: 13 }}>
          Nada registrado ainda.
        </p>
      )}
    </section>
  );
}
