// Uçtan uca: API üretim kipinde (NODE_ENV=production, dev-login yok, HSTS, gerçek CSP) derlenmiş web/dist'i sunar.
// Entra yerine sahte OIDC sağlayıcısı (tests/helpers/fakeoidc.ts): uygulama gerçek ihraççı adresini kullanır, sunucu
// tarafındaki keşif/jeton istekleri sahte sağlayıcıya gider. Tarayıcının yetkilendirme adımını Playwright yakalar ve
// buradaki yardımcıdan (127.0.0.1:OIDC_HELPER_PORT) aldığı kodla dönüş adresine yönlendirir.
// Fotoğraf deposu bellekte (üretimde yerel depo yasak; Azure yok). FRONT_DOOR_ID verilmez.
import { createServer } from 'node:http';
import { buildApp } from '../../server/src/app.ts';
import { loadConfig } from '../../server/src/config.ts';
import { assertOrgDb, createDb } from '../../server/src/db.ts';
import type { BlobStore } from '../../server/src/storage/blob.ts';
import { FakeOidc } from '../../tests/helpers/fakeoidc.ts';
import { DB_URL, OIDC_HELPER_PORT, PROD_PAY_KEY, PROD_PORT, PROD_TENANT, PROD_USERS } from './env.ts';

const fake = new FakeOidc();
if (fake.tenant !== PROD_TENANT) throw new Error('Sahte kiracı kimliği e2e sabitiyle aynı olmalı');

const config = loadConfig({
  NODE_ENV: 'production',
  DATABASE_URL: DB_URL,
  PAY_ENC_KEY: PROD_PAY_KEY,
  PUBLIC_URL: `http://localhost:${PROD_PORT}`,
  ENTRA_TENANT_ID: fake.tenant,
  ENTRA_CLIENT_ID: fake.clientId,
  ENTRA_CLIENT_SECRET: fake.clientSecret,
  PHOTO_STORE: 'local',
  WEB_DIST_DIR: 'web/dist',
  TRUST_PROXY_HOPS: '0',
});
if (config.env !== 'production' || config.devLoginAllowed || config.frontDoorId) throw new Error('Üretim kipi beklenir');
if (!config.webDistDir) throw new Error('WEB_DIST_DIR verilmeli');

const photos = new Map<string, Buffer>();
const memoryStore: BlobStore = {
  put: async (k, b) => { photos.set(k, b); },
  get: async (k) => photos.get(k) ?? null,
  delete: async (k) => { photos.delete(k); },
};

assertOrgDb(config.databaseUrl, { test: true });
const db = createDb(config.databaseUrl);
const app = await buildApp(db, config, { oidcFetch: fake.fetch, blobStore: memoryStore });
await app.listen({ port: PROD_PORT, host: '127.0.0.1' });

// Tarayıcı adımı: ?url=<yetkilendirme adresi>&who=admin|user → { location: <dönüş adresi?code&state> }
const helper = createServer((req, res) => {
  const u = new URL(req.url ?? '/', `http://127.0.0.1:${OIDC_HELPER_PORT}`);
  const who = u.searchParams.get('who') === 'user' ? PROD_USERS.user : PROD_USERS.admin;
  const authUrl = u.searchParams.get('url');
  if (u.pathname !== '/authorize' || !authUrl) { res.writeHead(404).end(); return; }
  const redirect = URL.canParse(authUrl) ? new URL(authUrl).searchParams.get('redirect_uri') : null;
  if (!redirect || !URL.canParse(redirect)) { res.writeHead(400).end(); return; } // yetkilendirme adresi değil
  const { code, state } = fake.authorize(authUrl, {
    tid: fake.tenant, oid: who.oid, preferred_username: who.email, name: who.name,
  });
  const back = new URL(redirect);
  back.searchParams.set('code', code);
  back.searchParams.set('state', state);
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ location: back.href }));
});
helper.listen(OIDC_HELPER_PORT, '127.0.0.1');

const stop = async () => { helper.close(); await app.close(); await db.end(); process.exit(0); };
process.once('SIGTERM', () => void stop());
process.once('SIGINT', () => void stop());
