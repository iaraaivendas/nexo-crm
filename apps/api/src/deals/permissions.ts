import * as schema from "@nexo/db";
import { desc, eq, sql } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import { HttpError } from "../lib/errors.ts";

/**
 * Quem edita cards e contatos (decisão do Matheus, 14/12/2026). Os papéis "dono e gestor"
 * são o papel `admin` da organização (o superadmin age como admin); "vendedor" é o `usuario`.
 * - dono e gestor editam e movem qualquer card;
 * - vendedor edita e move só o card em que é o responsável; no card sem responsável, só se
 *   atribui a ele;
 * - o contato segue o card mais recente dele (o que a caixa e a ficha mostram).
 */
export const DealForbidden = () =>
  new HttpError(403, {
    error: "deal_forbidden",
    message: "Só o responsável, o gestor ou o dono editam este card.",
  });

export const ContactForbidden = () =>
  new HttpError(403, {
    error: "contact_forbidden",
    message: "Só o responsável pelo card, o gestor ou o dono editam este contato.",
  });

/** Dono e gestor (papel `admin`) e o superadmin editam tudo. */
export function editsAllDeals(request: FastifyRequest): boolean {
  return request.user?.role === "superadmin" || request.membership?.role === "admin";
}

/** O pedido só põe quem pede como responsável (nada mais muda). */
function onlySelfAssign(patch: Record<string, unknown>, userId: string): boolean {
  const keys = Object.keys(patch).filter((k) => patch[k] !== undefined);
  return keys.length === 1 && keys[0] === "assignedTo" && patch.assignedTo === userId;
}

export function assertCanEditDeal(
  request: FastifyRequest,
  deal: { assignedTo: string | null },
  patch: Record<string, unknown>,
) {
  if (editsAllDeals(request)) return;
  const me = request.user?.id ?? "";
  if (deal.assignedTo !== null && deal.assignedTo === me) return;
  if (deal.assignedTo === null && onlySelfAssign(patch, me)) return;
  throw DealForbidden();
}

export async function assertCanEditContact(
  request: FastifyRequest,
  tx: schema.Tx,
  contactId: string,
) {
  if (editsAllDeals(request)) return;
  const d = schema.deals;
  const [latest] = await tx
    .select({ assignedTo: d.assignedTo })
    .from(d)
    .where(eq(d.contactId, contactId))
    .orderBy(desc(d.createdAt), sql`${d.id} desc`)
    .limit(1);
  if (!latest) return;
  if (latest.assignedTo === null || latest.assignedTo !== request.user?.id) {
    throw ContactForbidden();
  }
}
