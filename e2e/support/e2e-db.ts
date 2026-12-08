// Uçtan uca testlerin kendi veritabanı (Task 17 fix round 1 Z3): org_sema_e2e. vitest org_sema_test'i kullanır; ikisi aynı
// anda koşabilir (e2e'nin yıkıcı SQL'i ve tohumu vitest'in verisine dokunmaz).
//   node e2e/support/e2e-db.ts create [--keep]  → (varsa silinip) açılır ve göç uygulanır; --keep: varsa korunur (E2E_REUSE)
//   node e2e/support/e2e-db.ts drop             → silinir (bağlı oturumlar kapatılarak)
// Playwright yapılandırması sunucular açılmadan önce `create`, koşu bitince (sunucular durduktan sonra) `drop` çağırır. E2E_DATABASE_URL başka bir
// veritabanını gösteriyorsa hiçbir şey yapılmaz (açma/silme yalnız org_sema_e2e için).
import { assertOrgDb, createDb } from '../../server/src/db.ts';
import { migrate } from '../../server/src/migrate.ts';
import { DB_URL } from './env.ts';

export const E2E_DB = 'org_sema_e2e';

function dbName(url: string): string {
  return /^[a-z]+:\/\/[^/]*\/([^/?]+)/.exec(url)?.[1] ?? '';
}

/** Aynı sunucudaki bakım veritabanı (postgres). */
function maintenanceUrl(url: string): string {
  const u = new URL(url);
  u.pathname = '/postgres';
  return u.href;
}

export async function createE2eDb(keep: boolean): Promise<void> {
  if (dbName(DB_URL) !== E2E_DB) return;
  assertOrgDb(DB_URL, { test: true });
  const admin = createDb(maintenanceUrl(DB_URL), 1);
  try {
    const exists = (await admin.query('select 1 from pg_database where datname = $1', [E2E_DB])).rowCount === 1;
    if (exists && !keep) await admin.query(`drop database ${E2E_DB} with (force)`);
    if (!exists || !keep) await admin.query(`create database ${E2E_DB}`);
  } finally {
    await admin.end();
  }
  await migrate(DB_URL);
}

export async function dropE2eDb(): Promise<void> {
  if (dbName(DB_URL) !== E2E_DB) return;
  assertOrgDb(DB_URL, { test: true });
  const admin = createDb(maintenanceUrl(DB_URL), 1);
  try {
    await admin.query(`drop database if exists ${E2E_DB} with (force)`);
  } finally {
    await admin.end();
  }
}

if (import.meta.main) {
  const [cmd, flag] = process.argv.slice(2);
  if (cmd === 'create') await createE2eDb(flag === '--keep');
  else if (cmd === 'drop') await dropE2eDb();
  else throw new Error('kullanım: e2e-db.ts create [--keep] | drop');
}
