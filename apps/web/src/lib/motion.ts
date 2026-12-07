/** Lê uma duração (`--modal-close-dur`, `--toast-close`…) do `:root`, em ms. */
export function cssMs(name: string, fallback: number): number {
  if (typeof window === "undefined") return fallback;
  const v = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(v) ? v : fallback;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
