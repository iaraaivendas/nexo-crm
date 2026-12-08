/** PATCH de um campo do card: só a chave alterada; vazio vira `null` para limpar. */
export function fieldPatch(key: string, value: string): { fields: Record<string, string | null> } {
  return { fields: { [key]: value || null } };
}
