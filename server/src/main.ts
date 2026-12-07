// API sunucusu: pnpm dev:api (geliştirmede 127.0.0.1:4380).
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { assertOrgDb, createDb } from './db.ts';

const config = loadConfig();
assertOrgDb(config.databaseUrl);
const db = createDb(config.databaseUrl);
const app = await buildApp(db, config, { logger: true });

const port = Number(process.env.PORT?.trim() || 4380);
if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('PORT geçersiz');
// Kapsayıcıda tüm arayüzler; geliştirmede yalnız yerel.
const host = process.env.HOST?.trim() || (config.env === 'production' ? '0.0.0.0' : '127.0.0.1');

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  app.log.info({ signal }, 'kapanıyor');
  await app.close();
  await db.end();
}
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port, host });
