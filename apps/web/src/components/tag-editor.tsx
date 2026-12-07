import { X } from "lucide-react";
import { type KeyboardEvent, useId, useState } from "react";

/** Tags como chips removíveis + campo para adicionar (Enter ou vírgula). */
export function TagEditor({
  tags,
  onChange,
  label = "Tags",
  disabled = false,
}: {
  tags: string[];
  onChange: (next: string[]) => void;
  label?: string;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const id = useId();
  const add = () => {
    const t = draft.trim().replace(/,$/, "").trim();
    setDraft("");
    if (!t || tags.some((x) => x.toLowerCase() === t.toLowerCase())) return;
    onChange([...tags, t]);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add();
    } else if (e.key === "Backspace" && !draft && tags.length) {
      onChange(tags.slice(0, -1));
    }
  };
  return (
    <div className="tag-editor">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <div className="tag-editor-box">
        {tags.map((t) => (
          <span key={t} className="chip chip-mute tag-chip">
            {t}
            {disabled ? null : (
              <button
                type="button"
                className="tag-remove"
                onClick={() => onChange(tags.filter((x) => x !== t))}
                aria-label={`Tirar a tag ${t}`}
              >
                <X aria-hidden="true" />
              </button>
            )}
          </span>
        ))}
        {disabled ? null : (
          <input
            id={id}
            className="tag-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={add}
            placeholder={tags.length ? "Adicionar" : "Adicionar tag"}
          />
        )}
      </div>
    </div>
  );
}
