import { Link, useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useDeferredValue, useId, useState } from "react";
import { useContacts, useStartConversation } from "../../features/contacts/api.ts";
import { formatPhone } from "../../lib/format.ts";
import { Avatar } from "../avatar.tsx";
import { errorMessage } from "../states.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import { SkeletonLines } from "../ui/reveal.tsx";
import { toast } from "../ui/toast.tsx";

/** Escolhe um contato e abre (ou cria) a conversa com ele. */
export function NewConversationDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [q, setQ] = useState("");
  const deferred = useDeferredValue(q.trim());
  const contacts = useContacts({ q: deferred || undefined, limit: 8 });
  const start = useStartConversation();
  const navigate = useNavigate();
  const id = useId();

  const choose = (contactId: string) =>
    start.mutate(contactId, {
      onSuccess: (c) => {
        onOpenChange(false);
        setQ("");
        void navigate({ to: "/caixa/$id", params: { id: c.id }, search: {} });
      },
      onError: (e) => toast.error(errorMessage(e)),
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Nova conversa"
        description="Escolha o contato. Se já existir conversa com ele, ela abre."
        initialFocus="input"
      >
        <div className="search-field">
          <Search aria-hidden="true" />
          <label htmlFor={id} className="sr-only">
            Buscar contato por nome ou número
          </label>
          <Input
            id={id}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nome ou número"
            autoComplete="off"
          />
        </div>
        <div className="pick-list" aria-busy={contacts.isFetching}>
          {contacts.isLoading ? (
            <SkeletonLines rows={4} />
          ) : contacts.data?.items.length ? (
            <ul>
              {contacts.data.items.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="pick-item"
                    onClick={() => choose(c.id)}
                    disabled={start.isPending}
                  >
                    <Avatar name={c.name} size={32} />
                    <span className="pick-main">
                      <span className="ellipsis">{c.name}</span>
                      <span className="mono muted">{formatPhone(c.phone)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted" style={{ fontSize: 13, padding: "8px 2px" }}>
              Nenhum contato encontrado.
            </p>
          )}
        </div>
        <p className="muted" style={{ fontSize: 13 }}>
          Não achou?{" "}
          <Link
            to="/contatos"
            search={{ novo: true }}
            className="link"
            onClick={() => onOpenChange(false)}
          >
            Cadastrar contato
          </Link>
        </p>
      </DialogContent>
    </Dialog>
  );
}
