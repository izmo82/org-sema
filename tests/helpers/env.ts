import { assertOrgDb, createDb, type Db } from '../../server/src/db.ts';

export const DEFAULT_TEST_DATABASE_URL = 'postgres://localhost:5432/org_sema_test';
export const TEST_URL = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;

/** Yalnız org_sema_test'e bağlanır. */
export function testDb(max = 5): Db {
  assertOrgDb(TEST_URL, { test: true });
  return createDb(TEST_URL, max);
}
