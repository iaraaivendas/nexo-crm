import { ChevronDown, X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/utils.ts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";

/** Filtro em botão com menu; ligado, mostra o valor e um "x" para tirar. */
export function FilterMenu({
  label,
  value,
  onClear,
  children,
}: {
  label: string;
  /** texto do valor escolhido; ausente = filtro desligado */
  value?: string | null;
  onClear: () => void;
  children: ReactNode;
}) {
  const active = Boolean(value);
  return (
    <span className={cn("fchip", active && "is-active")}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="fchip-btn">
            <span className="ellipsis">
              {label}
              {active ? `: ${value}` : ""}
            </span>
            <ChevronDown aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent label={label}>
          <DropdownMenuLabel>{label}</DropdownMenuLabel>
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
      {active ? (
        <button
          type="button"
          className="fchip-clear"
          aria-label={`Tirar filtro de ${label.toLowerCase()}`}
          onClick={onClear}
        >
          <X aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}
