/** Mensagem do aceite de convite a partir do código de erro do Better Auth. */
export function acceptInviteError(code: string | null, isError: boolean): string {
  if (code === "USER_ALREADY_EXISTS" || code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL")
    return "Já existe uma conta com este e-mail. Use “Já tenho conta”.";
  if (code === "INVALID_EMAIL_OR_PASSWORD") return "Senha incorreta.";
  return isError ? "Não foi possível aceitar o convite. Tente de novo." : "";
}
