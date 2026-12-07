import { initials } from "../lib/format.ts";
import { cn } from "../lib/utils.ts";

type Tone = "neutral" | "ana" | "team" | "warn" | "nav";

const TONES: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: "#E9E5DC", fg: "#1B2A2E" },
  ana: { bg: "#E3F1EE", fg: "#0A554C" },
  team: { bg: "#F6E7D6", fg: "#7A3F06" },
  warn: { bg: "#FBEEDC", fg: "#8A4B06" },
  nav: { bg: "#C9D6D6", fg: "#14262B" },
};

export function Avatar({
  name,
  size = 36,
  tone = "neutral",
  className,
  label,
}: {
  name: string;
  size?: number;
  tone?: Tone;
  className?: string;
  /** texto para leitor de tela; sem ele o avatar é decorativo */
  label?: string;
}) {
  const t = TONES[tone];
  const style = {
    width: size,
    height: size,
    background: t.bg,
    color: t.fg,
    fontSize: Math.max(10, Math.round(size * 0.36)),
  };
  if (label) {
    return (
      <span className={cn("avatar", className)} style={style} role="img" aria-label={label}>
        {initials(name)}
      </span>
    );
  }
  return (
    <span className={cn("avatar", className)} style={style} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
