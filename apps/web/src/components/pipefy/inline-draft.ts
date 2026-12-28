import { type ChangeEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";

type Field = HTMLInputElement | HTMLTextAreaElement;

/**
 * Campo editado no lugar: guarda o rascunho enquanto a pessoa digita e salva ao sair do campo
 * (ou com Enter, num campo de uma linha). Esc desiste e volta ao valor salvo.
 * Fora da edição o rascunho acompanha o valor salvo, para o "Desfazer" e as mudanças
 * de outras telas aparecerem no campo.
 */
export function useInlineDraft(
  value: string,
  onCommit: (next: string) => void,
  { required = false }: { required?: boolean } = {},
) {
  const [draft, setDraft] = useState(value);
  const editing = useRef(false);
  const cancel = useRef(false);

  useEffect(() => {
    if (!editing.current) setDraft(value);
  }, [value]);

  return {
    value: draft,
    onChange: (e: ChangeEvent<Field>) => setDraft(e.currentTarget.value),
    onFocus: () => {
      editing.current = true;
    },
    onBlur: () => {
      editing.current = false;
      const next = draft.trim();
      if (cancel.current || next === value.trim() || (required && !next)) {
        cancel.current = false;
        setDraft(value);
        return;
      }
      onCommit(next);
    },
    onKeyDown: (e: KeyboardEvent<Field>) => {
      if (e.key === "Escape") {
        // não fecha o card: só desiste desta edição
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        cancel.current = true;
        e.currentTarget.blur();
      } else if (e.key === "Enter" && e.currentTarget instanceof HTMLInputElement) {
        e.preventDefault();
        e.currentTarget.blur();
      }
    },
  };
}
