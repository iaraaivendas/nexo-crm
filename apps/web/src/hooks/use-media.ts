import { useSyncExternalStore } from "react";

/** `true` quando a media query casa; atualiza no resize. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export const DESKTOP = "(min-width: 1024px)";
export const WIDE = "(min-width: 1280px)";
/** toque sem mouse: arrastar dá lugar ao menu "Mover para…" */
export const COARSE = "(pointer: coarse)";
