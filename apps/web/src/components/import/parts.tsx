import { CircleCheck } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils.ts";
import { plural } from "./read-file.ts";

export type Tone = "ok" | "info" | "mute" | "danger";

const TONE: Record<Tone, string> = {
  ok: "chip-ok",
  info: "chip-ana",
  mute: "chip-mute",
  danger: "chip-danger",
};

/** Contadores da prévia; os que dão zero não aparecem. */
export function TotalChips({
  label,
  items,
}: {
  label: string;
  items: { n: number; one: string; many: string; tone: Tone }[];
}) {
  const shown = items.filter((i) => i.n > 0);
  if (!shown.length) return null;
  return (
    <ul className="imp-totals" aria-label={label}>
      {shown.map((i) => (
        <li key={i.one} className={cn("chip", TONE[i.tone])}>
          {plural(i.n, i.one, i.many)}
        </li>
      ))}
    </ul>
  );
}

/** Linhas recusadas, com o número da linha no arquivo e o motivo. */
export function RefusedRows({ rows }: { rows: { line: number; reason?: string }[] }) {
  if (!rows.length) return null;
  return (
    <ul className="imp-rows" aria-label="Linhas recusadas">
      {rows.map((r) => (
        <li key={r.line} className="imp-row">
          <span className="imp-row-line num">Linha {r.line}</span>
          <span className="imp-row-main">{r.reason}</span>
        </li>
      ))}
    </ul>
  );
}

export function DoneBox({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <div className="imp-done" role="status">
      <CircleCheck aria-hidden="true" />
      <div className="imp-done-main">
        <strong>Importação concluída</strong>
        {children}
        <div className="imp-actions">{actions}</div>
      </div>
    </div>
  );
}

/** O que a importação faz e não faz, sempre à vista. */
export function ImportNotes({ items }: { items: ReactNode[] }) {
  return (
    <ul className="imp-notes muted">
      {items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lista fixa, nunca reordena
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}
