const LABELS: Record<string, string> = {
  name: "nome",
  email: "e-mail",
  origin: "origem",
  tags: "tags",
  notes: "observações",
  "fields.pre_reserva": "pré-reserva",
};

function label(key: string): string {
  return LABELS[key] ?? key.replace(/^fields\./, "").replaceAll("_", " ");
}

/** Campos de uma edição na linha do tempo ("nome, e-mail e tags"). */
export function editedFields(keys: string[]): string {
  const names = keys.map(label);
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;
}
