import { useMe } from "../auth/api.ts";
import type { Me } from "../auth/types.ts";
import { useDeal } from "./api.ts";

/**
 * Quem edita cards e contatos (decisão do Matheus, 14/12/2026; a regra vale no servidor,
 * aqui a tela só desabilita). Dono e gestor = papel `admin` (e o superadmin): editam tudo.
 * Vendedor = papel `usuario`: edita só o card em que é o responsável e, no card sem
 * responsável, só se atribui a ele. O contato segue o card mais recente dele.
 */
export const DEAL_LOCK_HINT = "Só o responsável, o gestor ou o dono editam este card.";
export const CONTACT_LOCK_HINT =
  "Só o responsável pelo card, o gestor ou o dono editam este contato.";

/** Quem está vendo a tela; `null` enquanto a sessão não carregou (o servidor decide). */
export type Viewer = { id: string; editsAll: boolean } | null;

export function viewerOf(me: Me | null | undefined): Viewer {
  if (!me?.user) return null;
  return {
    id: me.user.id,
    editsAll: me.membership?.role === "admin" || me.user.role === "superadmin",
  };
}

export function canEditDeal(viewer: Viewer, assignedTo: string | null | undefined): boolean {
  if (!viewer || viewer.editsAll) return true;
  return Boolean(assignedTo) && assignedTo === viewer.id;
}

/** Card sem responsável que o vendedor não edita, mas pode pegar para si. */
export function canClaimDeal(viewer: Viewer, assignedTo: string | null | undefined): boolean {
  return !assignedTo && !canEditDeal(viewer, assignedTo);
}

export function useViewer(): Viewer {
  return viewerOf(useMe().data);
}

/** O contato está travado para quem vê (o card mais recente dele não é seu)? */
export function useContactLocked(contact: { deal: { id: string } | null }): boolean {
  const viewer = useViewer();
  const deal = useDeal(contact.deal?.id ?? null);
  if (!contact.deal || !deal.data) return false;
  return !canEditDeal(viewer, deal.data.assignedTo?.id);
}
