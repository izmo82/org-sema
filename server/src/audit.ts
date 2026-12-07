import type { Id } from '@os/domain';
import type { Queryable } from './db.ts';

export interface AuditEntry {
  actorId: Id | null;
  action: string;
  resourceType?: string;
  resourceId?: string;
  /** Maaş/maliyet değeri, jeton ya da gizli değer içermez. */
  detail?: object;
}

/** Denetim kaydı. Yazma uçlarında değişiklikle aynı transaction'daki `Queryable` verilir. */
export async function audit(q: Queryable, e: AuditEntry): Promise<void> {
  await q.query(
    'insert into audit_log(actor_id, action, resource_type, resource_id, detail) values ($1,$2,$3,$4,$5)',
    [e.actorId, e.action, e.resourceType ?? null, e.resourceId ?? null, JSON.stringify(e.detail ?? {})],
  );
}
