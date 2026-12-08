// Bir kez, testlerden önce: test veritabanı göçü, e2e kullanıcıları, büyük tohum, eski oturum dosyaları silinir.
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { prepareDb, seed } from './db.ts';
import { ROOT } from './env.ts';

export default async function globalSetup(): Promise<void> {
  await prepareDb();
  seed('large');
  rmSync(join(ROOT, 'e2e/.auth'), { recursive: true, force: true });
}
