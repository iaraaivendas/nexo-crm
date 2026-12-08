/** Nome de instância da Evolution aceito pelo Nexo (o mesmo na API e na tela). */
export const INSTANCE_NAME_PATTERN = /^[a-zA-Z0-9_-]{2,64}$/;

export function isInstanceName(value: string): boolean {
  return INSTANCE_NAME_PATTERN.test(value);
}
