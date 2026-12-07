import { eq } from "drizzle-orm";
import type { Db } from "./client.ts";
import type { Cipher } from "./crypto.ts";
import * as schema from "./schema/index.ts";
import { withOrg } from "./with-org.ts";

type LinkRow = typeof schema.googleCalendarLinks.$inferSelect;

/** O que precisamos do cliente do Google para renovar o token (evita depender dele aqui). */
export interface GoogleRefresher {
  refresh(
    refreshToken: string,
  ): Promise<{ accessToken: string; refreshToken: string | null; expiresAt: Date }>;
}

const MARGIN_MS = 60_000;

/**
 * Access token válido do vínculo. Renova fora de transação quando falta menos de 1 min e grava
 * o novo token. Acesso revogado (`invalid_grant`) fica em `last_error` para a tela pedir reconexão.
 */
export async function googleAccessToken(
  db: Db,
  link: LinkRow,
  deps: { cipher: Cipher; google: GoogleRefresher },
): Promise<string> {
  if (link.tokenExpiresAt.getTime() - Date.now() > MARGIN_MS) {
    return deps.cipher.decrypt(link.accessTokenEncrypted);
  }
  const l = schema.googleCalendarLinks;
  try {
    const fresh = await deps.google.refresh(deps.cipher.decrypt(link.refreshTokenEncrypted));
    await withOrg(db, link.organizationId, (tx) =>
      tx
        .update(l)
        .set({
          accessTokenEncrypted: deps.cipher.encrypt(fresh.accessToken),
          tokenExpiresAt: fresh.expiresAt,
          ...(fresh.refreshToken && {
            refreshTokenEncrypted: deps.cipher.encrypt(fresh.refreshToken),
          }),
        })
        .where(eq(l.id, link.id)),
    );
    return fresh.accessToken;
  } catch (error) {
    if ((error as { reason?: string }).reason === "invalid_grant") {
      await withOrg(db, link.organizationId, (tx) =>
        tx
          .update(l)
          .set({ lastError: "O acesso ao Google foi revogado. Conecte a conta de novo." })
          .where(eq(l.id, link.id)),
      );
    }
    throw error;
  }
}
