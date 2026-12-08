// Senaryo kayıtları: üst bilgi, işlem günlüğü, revizyon kapısı.
import { storedOpBodySchema, type OpBody, type ScenarioOp } from '@os/domain';
import { decryptPay, encryptPay } from '../crypto.ts';
import type { Queryable } from '../db.ts';
import { AppError, notFound } from '../errors.ts';

export type ScenarioStatus = 'draft' | 'approved' | 'archived';

export interface ScenarioMeta {
  id: string;
  name: string;
  status: ScenarioStatus;
  baseVersion: number;
  liveVersion: number;
  raisePct: number;
  paramsYear: number;
  revision: number;
  createdBy: string | null;
  createdAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
}

interface Row {
  id: string; name: string; status: ScenarioStatus; base_version: number; live_version: number; raise_pct: number; params_year: number;
  revision: number; created_by: string | null; created_at: Date; approved_by: string | null; approved_at: Date | null;
}

const COLS = `s.id, s.name, s.status, s.base_version, m.version as live_version, s.raise_pct, s.params_year, s.revision,
  s.created_by, s.created_at, s.approved_by, s.approved_at`;

const toMeta = (r: Row): ScenarioMeta => ({
  id: r.id, name: r.name, status: r.status, baseVersion: r.base_version, liveVersion: r.live_version, raisePct: r.raise_pct,
  paramsYear: r.params_year, revision: r.revision, createdBy: r.created_by, createdAt: r.created_at.toISOString(),
  approvedBy: r.approved_by, approvedAt: r.approved_at?.toISOString() ?? null,
});

/** Liste: her senaryo için işlem sayısı da (Senaryolar tablosu). İşlem gövdeleri listede yok. */
export async function listScenarios(q: Queryable): Promise<(ScenarioMeta & { opCount: number })[]> {
  const { rows } = await q.query<Row & { op_count: number }>(
    `select ${COLS}, (select count(*)::int from scenario_ops o where o.scenario_id = s.id) as op_count
     from scenarios s cross join org_meta m order by s.created_at desc, s.id`);
  return rows.map((r) => ({ ...toMeta(r), opCount: r.op_count }));
}

export async function getScenario(q: Queryable, id: string): Promise<ScenarioMeta | null> {
  const r = (await q.query<Row>(`select ${COLS} from scenarios s cross join org_meta m where s.id = $1`, [id])).rows[0];
  return r ? toMeta(r) : null;
}

/**
 * İşlem gövdesi veritabanına yazılmadan önce ücret alanı şifrelenir (people.pay_amount_enc ile aynı AES-256-GCM):
 * `payAmount` yerine `payAmountEnc` (base64). Senaryodaki ücretler de düz metin tutulmaz.
 */
export function sealOpBody(key: Buffer, b: OpBody): Record<string, unknown> {
  const enc = (n: number) => encryptPay(key, n).toString('base64');
  if (b.kind === 'setPay') {
    const { payAmount, ...rest } = b;
    return { ...rest, payAmountEnc: enc(payAmount) };
  }
  if (b.kind === 'addPerson') {
    const { payAmount, ...person } = b.person;
    return { ...b, person: { ...person, payAmountEnc: enc(payAmount) } };
  }
  return { ...b };
}

export function openOpBody(key: Buffer, stored: Record<string, unknown>): OpBody {
  const dec = (v: unknown) => decryptPay(key, Buffer.from(String(v), 'base64'));
  if (stored.kind === 'setPay') {
    const { payAmountEnc, ...rest } = stored;
    return storedOpBodySchema.parse({ ...rest, payAmount: dec(payAmountEnc) });
  }
  if (stored.kind === 'addPerson') {
    const { payAmountEnc, ...person } = stored.person as Record<string, unknown>;
    return storedOpBodySchema.parse({ ...stored, person: { ...person, payAmount: dec(payAmountEnc) } });
  }
  // Gevşek okuma: eski işlem de açılır (geri alınabilsin); onay her işlemi sıkı şemayla yeniden doğrular.
  return storedOpBodySchema.parse(stored);
}

export async function listOps(q: Queryable, scenarioId: string, key: Buffer): Promise<ScenarioOp[]> {
  const { rows } = await q.query<{ id: string; created_at: Date; created_by: string | null; body: Record<string, unknown> }>(
    'select id, created_at, created_by, body from scenario_ops where scenario_id = $1 order by seq', [scenarioId]);
  // createdBy: kullanıcı silinmişse null (ScenarioOp tipi string bekler; istemci null'a hazır olmalı).
  return rows.map((r) => ({ id: r.id, createdAt: r.created_at.toISOString(), createdBy: r.created_by as string, body: openOpBody(key, r.body) }));
}

export async function paramsYearExists(q: Queryable, year: number): Promise<boolean> {
  return ((await q.query('select 1 from payroll_params where year = $1', [year])).rowCount ?? 0) > 0;
}

/**
 * Senaryo satırını kilitler ve yazılabilirliği denetler: yoksa 404; taslak değilse 409 scenarioClosed;
 * istemcinin revizyonu güncel değilse 409 { error: 'staleRevision', revision }. `revision` verilmezse yalnız durum denetlenir.
 */
export async function lockDraft(q: Queryable, id: string, revision?: number): Promise<{ revision: number; baseVersion: number }> {
  const r = (await q.query<{ status: ScenarioStatus; revision: number; base_version: number }>(
    'select status, revision, base_version from scenarios where id = $1 for update', [id])).rows[0];
  if (!r) throw notFound();
  if (r.status !== 'draft') throw new AppError(409, 'scenarioClosed');
  if (revision !== undefined && revision !== r.revision) throw new AppError(409, 'staleRevision', { revision: r.revision });
  return { revision: r.revision, baseVersion: r.base_version };
}

export async function bumpRevision(q: Queryable, id: string): Promise<number> {
  return (await q.query<{ revision: number }>('update scenarios set revision = revision + 1 where id = $1 returning revision', [id])).rows[0]!.revision;
}
