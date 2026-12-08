import { assertOrgDb, createDb, type Db } from '../../server/src/db.ts';

export const DEFAULT_TEST_DATABASE_URL = 'postgres://localhost:5432/org_sema_test';
export const TEST_URL = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;

const pools = new WeakSet<Db>();

/** Yalnız org_sema_test'e bağlanır. */
export function testDb(max = 5): Db {
  assertOrgDb(TEST_URL, { test: true });
  const db = createDb(TEST_URL, max);
  pools.add(db);
  return db;
}

/** testDb'nin açtığı gerçek havuz mu (sahte ya da sarılmış havuz değil). */
export function isTestPool(db: Db): boolean {
  return pools.has(db);
}

/**
 * Yalnız org_sema_test; havuzdaki her bağlantı açılışta `role` ayarıyla (`options=-c role=<rol>`, `SET ROLE` ile aynı) çalışır
 * (en az yetki denemesi). Test kullanıcısı yeni giriş açmadan role geçer; doğruluk `select current_user` ile denetlenmelidir.
 */
export function roleDb(role: string, max = 5): Db {
  if (!/^[a-z_][a-z0-9_]*$/.test(role)) throw new Error(`Geçersiz rol adı: ${role}`);
  assertOrgDb(TEST_URL, { test: true });
  const url = new URL(TEST_URL);
  url.searchParams.set('options', `-c role=${role}`);
  const db = createDb(url.toString(), max);
  pools.add(db);
  return db;
}
