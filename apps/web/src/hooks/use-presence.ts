import { useEffect, useRef, useState } from "react";
import { cssMs } from "../lib/motion.ts";

export type PresencePhase = "idle" | "open" | "closing";

/**
 * Orquestração dos snippets com `.is-open` / `.is-closing` (menu, modal, toast):
 * monta no estado de repouso, aplica `.is-open` no quadro seguinte para a transição correr,
 * e no fechamento troca por `.is-closing` e só desmonta depois da duração de fechamento do `:root`.
 */
export function usePresence(open: boolean, closeVar: string, closeFallbackMs: number) {
  const [mounted, setMounted] = useState(open);
  const [phase, setPhase] = useState<PresencePhase>("idle");
  const mountedRef = useRef(mounted);
  mountedRef.current = mounted;

  useEffect(() => {
    if (open) {
      setMounted(true);
      let second = 0;
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => setPhase("open"));
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    if (!mountedRef.current) return;
    setPhase("closing");
    const t = window.setTimeout(
      () => {
        setMounted(false);
        setPhase("idle");
      },
      cssMs(closeVar, closeFallbackMs),
    );
    return () => window.clearTimeout(t);
  }, [open, closeVar, closeFallbackMs]);

  return { mounted, phase };
}

export function phaseClass(phase: PresencePhase): string {
  if (phase === "open") return "is-open";
  if (phase === "closing") return "is-closing";
  return "";
}
