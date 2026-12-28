import { type CSSProperties, type ReactNode, type RefObject, useEffect, useRef } from "react";
import { initials } from "./format.ts";
import type { Stage } from "./types.ts";

export const stageVars = (color: string) => ({ "--stage": color }) as CSSProperties;

/** Chip da fase: fundo no tom da fase, texto na cor (cabeçalho "Fase atual" do card). */
export function StageChip({ stage, className = "" }: { stage: Stage; className?: string }) {
  return (
    <span
      style={stageVars(stage.color)}
      className={`inline-flex max-w-full items-center truncate rounded px-1.5 py-0.5 text-[13px] font-medium text-[color-mix(in_srgb,var(--stage)_85%,black)] bg-[color-mix(in_srgb,var(--stage)_10%,white)] border border-[color-mix(in_srgb,var(--stage)_22%,white)] ${className}`}
    >
      {stage.name}
    </span>
  );
}

export function Chip({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "ana" | "team" | "danger";
}) {
  const tones = {
    neutral: "bg-chip text-ink",
    ana: "bg-[color-mix(in_srgb,var(--color-ana)_12%,white)] text-ana font-medium",
    team: "bg-[color-mix(in_srgb,var(--color-team)_12%,white)] text-[#9a520a] font-medium",
    danger: "bg-[color-mix(in_srgb,var(--color-danger)_10%,white)] text-danger font-medium",
  } as const;
  return (
    <span
      className={`inline-flex max-w-full items-center truncate rounded px-1 py-0.5 text-xs leading-4 ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function Avatar({ name, size = 24 }: { name: string; size?: number }) {
  return (
    <span
      title={name}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--color-primary)_14%,white)] font-semibold text-primary"
    >
      {initials(name)}
    </span>
  );
}

/** Fecha popovers e diálogos com clique fora e Esc. */
export function useDismiss(open: boolean, onClose: () => void, ref: RefObject<HTMLElement | null>) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, ref]);
}

export function useEscape(onEscape: () => void) {
  const cb = useRef(onEscape);
  cb.current = onEscape;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cb.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}

export const inputClass =
  "h-10 w-full rounded border border-line bg-white px-3 text-sm text-ink placeholder:text-ink-3 outline-none transition-colors hover:border-[#cfc8ba] focus:border-primary focus:ring-2 focus:ring-primary/15";
