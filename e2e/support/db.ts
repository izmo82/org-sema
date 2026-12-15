// Test veritabanı yardımcıları: göç, e2e kullanıcıları, tohum. Yalnız test veritabanları (assertOrgDb; e2e: org_sema_e2e).
import { execFileSync } from 'node:child_process';
import { assertOrgDb, createDb } from '../../server/src/db.ts';
import { migrate } from '../../server/src/migrate.ts';
import { DB_URL, PROD_PAY_KEY, PROD_TENANT, PROD_USERS, ROOT, USERS } from './env.ts';

export type SeedSize = 'small' | 'large';

/** Şema güncel, e2e kullanıcıları var, bordro parametreleri tohumdaki hâliyle (vitest kalıntısı temizlenir). */
export async function prepareDb(): Promise<void> {
  assertOrgDb(DB_URL, { test: true });
  await migrate(DB_URL);
  const db = createDb(DB_URL, 1);
  try {
    await db.query('delete from payroll_params');
    // 2026-12-15: çıkış hakları parametreleri de tohumdaki hâline döner (önceki koşunun düzenlemesi kalmaz)
    await db.query('delete from exit_params');
    const upsert = async (email: string, name: string, role: string, tid: string, oid: string | null) => {
      await db.query('delete from users where lower(email) = lower($1)', [email]);
      await db.query('insert into users(entra_tid, entra_oid, email, display_name, role, active) values ($1,$2,$3,$4,$5,true)',
        [tid, oid, email, name, role]);
    };
    await upsert(USERS.admin.email, USERS.admin.name, 'admin', 'dev', null);
    await upsert(USERS.user.email, USERS.user.name, 'user', 'dev', null);
    await upsert(PROD_USERS.admin.email, PROD_USERS.admin.name, 'admin', PROD_TENANT, PROD_USERS.admin.oid);
    await upsert(PROD_USERS.user.email, PROD_USERS.user.name, 'user', PROD_TENANT, PROD_USERS.user.oid);
  } finally {
    await db.end();
  }
}

/**
 * Tohum (server/src/seed.ts, CLI ile: aynı kod yolu). Örgüt verisi ve senaryolar silinip yeniden yazılır; kullanıcılar ve
 * oturumlar kalır. `prod`: üretim sunucusunun anahtarıyla şifreler.
 */
export function seed(size: SeedSize, o: { prod?: boolean } = {}): void {
  assertOrgDb(DB_URL, { test: true });
  execFileSync(process.execPath, ['server/src/seed.ts', ...(size === 'small' ? ['--small'] : [])], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'development', DATABASE_URL: DB_URL, PAY_ENC_KEY: o.prod ? PROD_PAY_KEY : '' },
    stdio: 'pipe',
  });
}

/** Tek bir SQL sorgusu (yalnız test veritabanı); denetim amaçlı okumalar için. */
export async function query<T extends Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  assertOrgDb(DB_URL, { test: true });
  const db = createDb(DB_URL, 1);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.end();
  }
}
