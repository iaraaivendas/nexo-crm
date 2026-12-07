const IGNORED_JID = /@(g\.us|broadcast|newsletter|lid)$/i;

/**
 * Normaliza telefone para E.164 (`+55...`). Devolve `null` para grupos, status,
 * newsletters, `@lid` sem número e entradas que não são telefone.
 * Celular brasileiro sem o 9º dígito ganha o 9 (mesmo contato com e sem ele).
 */
export function normalizePhone(input: string): string | null {
  const raw = input.trim();
  if (!raw || IGNORED_JID.test(raw)) return null;

  const hasPlus = raw.startsWith("+");
  let digits = raw.replace(/@s\.whatsapp\.net$/i, "").replace(/\D/g, "");

  if (!hasPlus && (digits.length === 10 || digits.length === 11)) digits = `55${digits}`;

  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    const ddd = digits.slice(2, 4);
    let local = digits.slice(4);
    if (local.length === 8 && /^[6-9]/.test(local)) local = `9${local}`;
    return `+55${ddd}${local}`;
  }

  if (digits.length < 8 || digits.length > 15) return null;
  if (!hasPlus) return null;
  return `+${digits}`;
}
