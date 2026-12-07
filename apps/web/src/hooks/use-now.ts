import { useEffect, useState } from "react";

/** Relógio que re-renderiza a cada `intervalMs` (para "há 2 min", "aguardando 17 min"). */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}
