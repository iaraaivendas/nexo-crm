import { type ReactNode, useEffect, useState } from "react";
import { cssMs } from "../../lib/motion.ts";
import { cn } from "../../lib/utils.ts";

/**
 * Esqueleto que pulsa e cede lugar ao conteúdo (14-skeleton-reveal).
 * Com dado em cache na primeira pintura, mostra o conteúdo direto.
 */
export function Reveal({
  ready,
  skeleton,
  children,
  className,
}: {
  ready: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [revealed, setRevealed] = useState(ready);
  const [skeletonGone, setSkeletonGone] = useState(ready);

  useEffect(() => {
    if (!ready || revealed) return;
    const r = requestAnimationFrame(() => setRevealed(true));
    return () => cancelAnimationFrame(r);
  }, [ready, revealed]);

  useEffect(() => {
    if (!revealed || skeletonGone) return;
    const t = window.setTimeout(() => setSkeletonGone(true), cssMs("--reveal-dur", 400) + 40);
    return () => window.clearTimeout(t);
  }, [revealed, skeletonGone]);

  // A árvore fica estável (o conteúdo não remonta quando o esqueleto sai).
  const done = skeletonGone && ready;
  return (
    <div
      className={cn(!done && "t-skel t-skel--flow", !done && revealed && "is-revealed", className)}
      aria-busy={!ready}
    >
      {done ? null : (
        <div className="t-skel-skeleton is-pulsing" aria-hidden="true">
          {skeleton}
        </div>
      )}
      <div className={done ? undefined : "t-skel-content"}>{ready ? children : null}</div>
    </div>
  );
}

/** Barras de esqueleto genéricas. */
export function SkeletonLines({ rows = 4, height = 14 }: { rows?: number; height?: number }) {
  return (
    <div className="flex flex-col gap-3" style={{ padding: 4 }}>
      {Array.from({ length: rows }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: linhas estáticas do esqueleto
          key={i}
          className="sk"
          style={{ height, width: `${92 - ((i * 17) % 40)}%` }}
        />
      ))}
    </div>
  );
}
