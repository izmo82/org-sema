// API sunucusu: pnpm dev:api (geliştirmede 127.0.0.1:4380).
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { assertOrgDb, createDb } from './db.ts';
import { PURGE_INTERVAL_MS, purgeLeavers } from './retention.ts';
import { createBlobStore } from './storage/blob.ts';

const config = loadConfig();
assertOrgDb(config.databaseUrl);
const db = createDb(config.databaseUrl);
const blobs = await createBlobStore(config);
const app = await buildApp(db, config, { logger: true, blobStore: blobs });

const port = Number(process.env.PORT?.trim() || 4380);
if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('PORT geçersiz');
// Kapsayıcıda tüm arayüzler; geliştirmede yalnız yerel.
const host = process.env.HOST?.trim() || (config.env === 'production' ? '0.0.0.0' : '127.0.0.1');

/** KVKK saklama işi: açılışta ve 24 saatte bir. Kayıtta yalnız sayı; kişi bilgisi yok. */
async function runPurge(): Promise<void> {
  try {
    const count = await purgeLeavers(db, new Date(), { payKey: config.payEncKey, blobs });
    if (count > 0) app.log.info({ count }, 'saklama: ayrılanların kişisel verisi silindi');
  } catch (err) {
    app.log.error({ err }, 'saklama işi başarısız');
  }
}
const purgeTimer = setInterval(() => void runPurge(), PURGE_INTERVAL_MS);
purgeTimer.unref();

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  clearInterval(purgeTimer);
  app.log.info({ signal }, 'kapanıyor');
  await app.close();
  await db.end();
}
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port, host });
void runPurge();
