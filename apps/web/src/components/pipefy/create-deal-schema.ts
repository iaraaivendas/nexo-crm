import { z } from "zod";
import { formatPhoneBR, parseBRL } from "./format.ts";

/** Validação do formulário "Criar novo card" (fronteira do formulário, ver CLAUDE.md). */
export const createDealSchema = z.object({
  title: z.string().trim().min(1, "Informe o título do card"),
  contactName: z.string().trim().min(1, "Informe o nome do contato"),
  phone: z.string().transform((v, ctx) => {
    const phone = formatPhoneBR(v);
    if (!phone) {
      ctx.addIssue({ code: "custom", message: "Telefone com DDD, 10 ou 11 dígitos" });
      return z.NEVER;
    }
    return phone;
  }),
  stageId: z.string().min(1, "Escolha a fase"),
  value: z.string().transform((v, ctx) => {
    const n = parseBRL(v);
    if (Number.isNaN(n)) {
      ctx.addIssue({ code: "custom", message: "Valor inválido (ex.: 1.200,00)" });
      return z.NEVER;
    }
    return n;
  }),
  assignedTo: z.string().transform((v) => (v === "" ? null : v)),
  procedimento: z.string().trim(),
  observacoes: z.string().trim(),
});

export type CreateDealInput = z.input<typeof createDealSchema>;
export type CreateDealData = z.output<typeof createDealSchema>;

export function validateCreateDeal(
  input: CreateDealInput,
):
  | { ok: true; data: CreateDealData }
  | { ok: false; errors: Partial<Record<keyof CreateDealInput, string>> } {
  const r = createDealSchema.safeParse(input);
  if (r.success) return { ok: true, data: r.data };
  const errors: Partial<Record<keyof CreateDealInput, string>> = {};
  for (const issue of r.error.issues) {
    const key = issue.path[0] as keyof CreateDealInput | undefined;
    if (key && !errors[key]) errors[key] = issue.message;
  }
  return { ok: false, errors };
}
