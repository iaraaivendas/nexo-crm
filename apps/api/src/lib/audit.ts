import { auditLog, type Db, type Tx } from "@nexo/db";

export interface AuditEntry {
  actorUserId: string;
  impersonatedBy?: string | null;
  action: string;
  organizationId?: string | null;
  data?: Record<string, unknown>;
}

export async function audit(db: Db | Tx, entry: AuditEntry): Promise<void> {
  await db.insert(auditLog).values({
    actorUserId: entry.actorUserId,
    impersonatedBy: entry.impersonatedBy ?? null,
    action: entry.action,
    organizationId: entry.organizationId ?? null,
    data: entry.data ?? {},
  });
}
