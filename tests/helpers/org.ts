// Örgüt API testleri için ortak yardımcılar.
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OrgState } from '@os/domain';
import type { Db } from '../../server/src/db.ts';
import { seed } from '../../server/src/seed.ts';
import type { App, Session } from './app.ts';
import { testConfig } from './app.ts';

/** Küçük sentetik örgüt (1 hastane, 2 departman, 8 kişi); senaryolar ve önizlemeler de silinir. */
export async function resetOrg(db: Db): Promise<void> {
  await seed(db, { size: 'small', payKey: testConfig().payEncKey });
}

export async function getOrg(app: App, s: Session): Promise<OrgState> {
  const r = await app.inject({ method: 'GET', url: '/api/org', headers: { cookie: s.cookie } });
  if (r.statusCode !== 200) throw new Error(`GET /api/org ${r.statusCode}`);
  return r.json() as OrgState;
}

export const byName = (s: OrgState, firstName: string) => {
  const p = s.people.find((x) => x.firstName === firstName);
  if (!p) throw new Error(`kişi yok: ${firstName}`);
  return p;
};

export async function auditRows(db: Db, action: string): Promise<{ actor_id: string | null; resource_id: string | null; detail: Record<string, unknown> }[]> {
  return (await db.query('select actor_id, resource_id, detail from audit_log where action = $1 order by id', [action])).rows;
}

/** Testin fotoğraf deposu için geçici veri dizini. */
export async function tempDataDir(): Promise<{ dir: string; cleanup(): Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), 'org-sema-test-'));
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

/** Elle kurulan multipart gövdesi (tek dosya alanı). */
export function multipart(field: string, filename: string, contentType: string, data: Buffer): { payload: Buffer; headers: Record<string, string> } {
  const boundary = `----orgsema${randomUUID().replace(/-/g, '')}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { payload: Buffer.concat([head, data, tail]), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}
