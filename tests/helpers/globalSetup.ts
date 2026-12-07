import { assertOrgDb } from '../../server/src/db.ts';
import { migrate } from '../../server/src/migrate.ts';
import { TEST_URL } from './env.ts';

/** Test veritabanı her çalıştırmada güncel şemaya getirilir (yalnız org_sema_test). */
export default async function setup(): Promise<void> {
  assertOrgDb(TEST_URL, { test: true });
  await migrate(TEST_URL);
}
