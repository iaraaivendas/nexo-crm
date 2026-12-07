import { Search } from "lucide-react";
import { useDeferredValue, useId, useState } from "react";
import { useContacts } from "../features/contacts/api.ts";
import type { ContactSummary } from "../features/contacts/types.ts";
import { formatPhone } from "../lib/format.ts";
import { cn } from "../lib/utils.ts";
import { Avatar } from "./avatar.tsx";
import { Input } from "./ui/input.tsx";
import { SkeletonLines } from "./ui/reveal.tsx";

/** Busca por nome ou número e lista curta para escolher um contato (formulários). */
export function ContactPicker({
  value,
  onPick,
  label = "Contato",
  limit = 6,
}: {
  value: string | null;
  onPick: (contact: ContactSummary) => void;
  label?: string;
  limit?: number;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const deferred = useDeferredValue(q.trim());
  const contacts = useContacts({ q: deferred || undefined, limit });

  return (
    <>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-busca`}>
          {label}
        </label>
        <div className="search-field">
          <Search aria-hidden="true" />
          <Input
            id={`${id}-busca`}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nome ou número"
            autoComplete="off"
          />
        </div>
      </div>
      <div className="pick-list pick-list--short" aria-busy={contacts.isFetching}>
        {contacts.isLoading ? (
          <SkeletonLines rows={3} />
        ) : contacts.data?.items.length ? (
          <ul aria-label="Contatos encontrados">
            {contacts.data.items.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className={cn("pick-item", value === c.id && "is-picked")}
                  aria-pressed={value === c.id}
                  onClick={() => onPick(c)}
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
    </>
  );
}
