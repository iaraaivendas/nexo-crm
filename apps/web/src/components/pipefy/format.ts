const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const shortDate = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "short",
  timeZone: "America/Sao_Paulo",
});
const fullDate = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

export function formatBRL(value: number | null): string {
  return value === null ? "—" : brl.format(value);
}

/** "9 de dez." → "9 dez" (como o Pipefy mostra no histórico). */
export function formatShortDate(iso: string): string {
  return shortDate.format(new Date(iso)).replace(" de ", " ").replace(".", "");
}

export function formatDateTime(iso: string): string {
  return fullDate.format(new Date(iso)).replace(",", " às");
}

/** Tempo desde `iso` em relação a `now`: "agora", "há 5 min", "há 3 h", "há 2 d". */
export function formatRelative(iso: string, now: number = Date.now()): string {
  const diffMin = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (diffMin < 1) return "agora";
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `há ${diffH} h`;
  return `há ${Math.floor(diffH / 24)} d`;
}

/** Só dígitos; aceita 10 ou 11 dígitos (DDD + número). */
export function formatPhoneBR(input: string): string | null {
  const d = input.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (d.length !== 10 && d.length !== 11) return null;
  const ddd = d.slice(0, 2);
  const rest = d.slice(2);
  const cut = rest.length === 9 ? 5 : 4;
  return `+55 ${ddd} ${rest.slice(0, cut)}-${rest.slice(cut)}`;
}

/** Máscara do campo de telefone enquanto digita: "(51) 99999-0000". */
export function maskPhoneInput(input: string): string {
  const d = input.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  const ddd = d.slice(0, 2);
  const rest = d.slice(2);
  const cut = rest.length > 8 ? 5 : 4;
  return rest.length > cut
    ? `(${ddd}) ${rest.slice(0, cut)}-${rest.slice(cut)}`
    : `(${ddd}) ${rest}`;
}

/** "1.200,50" ou "1200.5" → 1200.5; vazio → null; inválido → NaN. */
export function parseBRL(input: string): number | null {
  const t = input.replace(/[R$\s]/g, "");
  if (t === "") return null;
  const normalized = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  return /^\d+(\.\d{1,2})?$/.test(normalized) ? Number(normalized) : Number.NaN;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")
  ).toUpperCase();
}
