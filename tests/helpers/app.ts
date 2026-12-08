// Test yardımcıları: uygulamayı test veritabanına karşı kurar, hızlı kullanıcı + oturum açar.
import { randomUUID } from 'node:crypto';
import { buildApp } from '../../server/src/app.ts';
import { COOKIE, createSession } from '../../server/src/auth/session.ts';
import { loadConfig, type Config } from '../../server/src/config.ts';
import type { Db } from '../../server/src/db.ts';
import { TEST_URL, isTestPool, roleDb, testDb } from './env.ts';
import { FakeOidc } from './fakeoidc.ts';

export type App = Awaited<ReturnType<typeof buildApp>>;
export type Role = 'admin' | 'user';

/** config.publicUrl'in kökeni; durum değiştiren her /api isteğinde Origin olarak gönderilir. */
export const TEST_ORIGIN = 'http://localhost:5380';
/** Test kullanıcılarının e-posta alanı; temizlik bununla yapılır. */
export const TEST_EMAIL_DOMAIN = 'test.local';
export const TEST_TENANT = '7c1d2e3f-0000-4000-8000-00000000a001';

/** NODE_ENV=test, test veritabanı, sahte Entra kiracısı (FakeOidc varsayılanlarıyla aynı). */
export function testConfig(over: Partial<Config> = {}): Config {
  const base = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: TEST_URL,
    PUBLIC_URL: TEST_ORIGIN,
    ENTRA_TENANT_ID: TEST_TENANT,
    ENTRA_CLIENT_ID: 'client-1',
    ENTRA_CLIENT_SECRET: 'client-secret-1',
  });
  return { ...base, ...over };
}

export interface Session {
  userId: string;
  email: string;
  role: Role;
  cookie: string;
  csrf: string;
  /** Durum değiştiren istek için hazır başlıklar: çerez + CSRF + Origin. */
  headers: Record<string, string>;
}

export interface TestApp {
  app: App;
  db: Db;
  /** Uygulamanın kullandığı havuz: normalde `db`; TEST_APP_ROLE verildiyse o role geçen ayrı havuz. */
  appDb: Db;
  config: Config;
  loginAs(role?: Role, o?: Omit<UserOpts, 'role'>): Promise<Session>;
}

export async function makeApp(o: { config?: Partial<Config>; oidcFetch?: typeof fetch; db?: Db; logStream?: { write(line: string): void } } = {}): Promise<TestApp> {
  const db = o.db ?? testDb();
  const config = testConfig(o.config);
  // TEST_APP_ROLE=org_sema_rw: uygulama (yalnız uygulama; test hazırlığı `db` ile) en az yetkili rolle çalışır. Verilmezse
  // davranış öncekiyle aynı. Sahte/sarılmış havuz veren testlerde uygulanmaz.
  const role = process.env.TEST_APP_ROLE?.trim();
  const appDb = role && (o.db === undefined || isTestPool(o.db)) ? roleDb(role) : db;
  if (appDb !== db) {
    const who = (await appDb.query<{ u: string }>('select current_user as u')).rows[0]!.u;
    if (who !== role) throw new Error(`TEST_APP_ROLE: bağlantı ${who} olarak çalışıyor`);
  }
  // Testler ağa çıkmaz: Entra istekleri her zaman sahte sağlayıcıya gider.
  const app = await buildApp(appDb, config, { oidcFetch: o.oidcFetch ?? new FakeOidc().fetch, logStream: o.logStream });
  return { app, db, appDb, config, loginAs: (role = 'user', u = {}) => loginAs(db, role, u) };
}

export async function closeApp(t: TestApp, o: { keepDb?: boolean } = {}): Promise<void> {
  await t.app.close();
  if (t.appDb !== t.db) await t.appDb.end();
  if (!o.keepDb) await t.db.end();
}

export interface UserOpts {
  role?: Role;
  email?: string;
  displayName?: string;
  active?: boolean;
  /** null: bekleyen kayıt (ilk Entra girişinde bağlanır). */
  oid?: string | null;
  tid?: string;
}

export async function createUser(db: Db, o: UserOpts = {}): Promise<{ id: string; email: string; role: Role }> {
  const role = o.role ?? 'user';
  const email = o.email ?? `${role}-${randomUUID().slice(0, 8)}@${TEST_EMAIL_DOMAIN}`;
  const oid = o.oid === undefined ? `oid-${randomUUID()}` : o.oid;
  const { rows } = await db.query<{ id: string }>(
    `insert into users(entra_tid, entra_oid, email, display_name, role, active) values ($1,$2,$3,$4,$5,$6) returning id`,
    [o.tid ?? TEST_TENANT, oid, email, o.displayName ?? `Test ${role}`, role, o.active ?? true],
  );
  return { id: rows[0]!.id, email, role };
}

/** HTTP'ye uğramadan kullanıcı + oturum açar (sonraki görevlerin API testleri için). */
export async function loginAs(db: Db, role: Role = 'user', o: Omit<UserOpts, 'role'> = {}): Promise<Session> {
  const u = await createUser(db, { ...o, role });
  const s = await createSession(db, u.id);
  const cookie = `${COOKIE}=${s.token}`;
  return { userId: u.id, email: u.email, role, cookie, csrf: s.csrf, headers: { cookie, 'x-csrf-token': s.csrf, origin: TEST_ORIGIN } };
}

/** Test kullanıcılarını siler (oturumlar zincirleme silinir; denetim kayıtlarında aktör null olur). */
export async function cleanupTestUsers(db: Db): Promise<void> {
  await db.query(`delete from users where email like $1`, [`%@${TEST_EMAIL_DOMAIN}`]);
}

/** Set-Cookie başlığından çerez değerini okur (yoksa undefined). */
export function cookieOf(res: { headers: Record<string, unknown> }, name: string): string | undefined {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw.map(String) : raw === undefined ? [] : [String(raw)];
  for (const c of list) {
    const [pair] = c.split(';');
    const i = pair!.indexOf('=');
    if (pair!.slice(0, i).trim() === name) return pair!.slice(i + 1);
  }
  return undefined;
}

/** Set-Cookie satırının tamamı (öznitelik denetimi için). */
export function setCookieLine(res: { headers: Record<string, unknown> }, name: string): string | undefined {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw.map(String) : raw === undefined ? [] : [String(raw)];
  return list.find((c) => c.startsWith(`${name}=`));
}
