import { useState } from "react";

/** Interruptor (27-toggle): o polegar viaja com o duplo quique; `.is-init` só após o 1º toque. */
export function Switch({
  checked,
  onCheckedChange,
  label,
  disabled = false,
  id,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  id?: string;
}) {
  const [init, setInit] = useState(false);
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={init ? "t-toggle is-init" : "t-toggle"}
      data-on={checked}
      onClick={() => {
        setInit(true);
        onCheckedChange(!checked);
      }}
    >
      <span className="t-toggle-thumb" />
    </button>
  );
}
