import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { requireAdmin, requireUser } from '../server/src/auth/guards.ts';
import { resolveEntraUser } from '../server/src/auth/entra.ts';
import { loadConfig } from '../server/src/config.ts';
import type { Db } from '../server/src/db.ts';
import { TEST_URL, testDb } from './helpers/env.ts';
import { FakeOidc } from './helpers/fakeoidc.ts';
import {
  TEST_EMAIL_DOMAIN, TEST_ORIGIN, TEST_TENANT, cleanupTestUsers, closeApp, cookieOf, createUser, makeApp, setCookieLine, type TestApp,
} from './helpers/app.ts';

let db: Db;
let t: TestApp;
let oidc: FakeOidc;

beforeAll(() => { db = testDb(); oidc = new FakeOidc(); });
afterAll(async () => { await cleanupTestUsers(db); await db.end(); });
beforeEach(async () => {
  await cleanupTestUsers(db);
  await db.query(`delete from audit_log where action like 'auth.%'`);
  await db.query('delete from oidc_flows');
  t = await makeApp({ db, oidcFetch: oidc.fetch });
});
afterEach(async () => { await closeApp(t, { keepDb: true }); });

const me = (cookie?: string) => t.app.inject({ method: 'GET', url: '/api/auth/me', headers: cookie ? { cookie } : {} });
const devLogin = (email: string, headers: Record<string, string> = { origin: TEST_ORIGIN }) =>
  t.app.inject({ method: 'POST', url: '/api/auth/dev-login', payload: { email }, headers });
const auditRows = async (action: string) =>
  (await db.query<{ actor_id: string | null; detail: Record<string, unknown>; resource_type: string | null; resource_id: string | null }>(
    'select actor_id, detail, resource_type, resource_id from audit_log where action = $1 order by id', [action])).rows;

describe('oturum: /api/auth/me', () => {
  it('oturumsuz 401', async () => {
    const r = await me();
    expect(r.statusCode).toBe(401);
    expect(r.json()).toEqual({ error: 'unauthorized' });
  });

  it('bozuk/bilinmeyen çerez 401', async () => {
    expect((await me('os_session=yok')).statusCode).toBe(401);
  });

  it('loginAs oturumu: kullanıcı ve csrf döner', async () => {
    const s = await t.loginAs('admin', { displayName: 'Ayşe Yönetici' });
    const r = await me(s.cookie);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ user: { id: s.userId, email: s.email, displayName: 'Ayşe Yönetici', role: 'admin', scope: { all: true } }, csrf: s.csrf });
  });
});

describe('geliştirme girişi: POST /api/auth/dev-login', () => {
  it('production config\'te uç yok: 404', async () => {
    const prod = await makeApp({ db, config: { env: 'production' } });
    try {
      const u = await createUser(db);
      const r = await prod.app.inject({ method: 'POST', url: '/api/auth/dev-login', payload: { email: u.email }, headers: { origin: TEST_ORIGIN } });
      expect(r.statusCode).toBe(404);
      expect(cookieOf(r, 'os_session')).toBeUndefined();
      // Origin olmadan da 404 (CSRF denetimi bulunmayan rotada çalışmaz)
      expect((await prod.app.inject({ method: 'POST', url: '/api/auth/dev-login', payload: { email: u.email } })).statusCode).toBe(404);
    } finally { await closeApp(prod, { keepDb: true }); }
  });

  it('NODE_ENV verilmemişse (boş → development varsayılanı) uç yok: 404', async () => {
    const cfg = loadConfig({ NODE_ENV: '', DATABASE_URL: TEST_URL, PUBLIC_URL: TEST_ORIGIN });
    expect(cfg.env).toBe('development');
    const unset = await makeApp({ db, config: cfg });
    try {
      const u = await createUser(db, { role: 'admin' });
      const r = await unset.app.inject({ method: 'POST', url: '/api/auth/dev-login', payload: { email: u.email }, headers: { origin: TEST_ORIGIN } });
      expect(r.statusCode).toBe(404);
      expect(cookieOf(r, 'os_session')).toBeUndefined();
    } finally { await closeApp(unset, { keepDb: true }); }
  });

  it('NODE_ENV=development ama publicUrl yerel değilse uç yok: 404', async () => {
    for (const publicUrl of ['https://org.kurum.com.tr', 'http://10.0.0.5:5380', 'http://localhost.kurum.com']) {
      const app = await makeApp({ db, config: { env: 'development', devLoginAllowed: true, publicUrl } });
      try {
        const u = await createUser(db);
        const r = await app.app.inject({ method: 'POST', url: '/api/auth/dev-login', payload: { email: u.email }, headers: { origin: new URL(publicUrl).origin } });
        expect(r.statusCode).toBe(404);
      } finally { await closeApp(app, { keepDb: true }); }
    }
    for (const publicUrl of ['http://127.0.0.1:5380', 'http://[::1]:5380', 'http://LOCALHOST:5380']) {
      const app = await makeApp({ db, config: { env: 'development', devLoginAllowed: true, publicUrl } });
      try {
        const u = await createUser(db);
        const r = await app.app.inject({ method: 'POST', url: '/api/auth/dev-login', payload: { email: u.email }, headers: { origin: new URL(publicUrl).origin } });
        expect(r.statusCode).toBe(200);
      } finally { await closeApp(app, { keepDb: true }); }
    }
  });

  it('development config\'te uç var', async () => {
    const dev = await makeApp({ db, config: { env: 'development' } });
    try {
      const u = await createUser(db);
      const r = await dev.app.inject({ method: 'POST', url: '/api/auth/dev-login', payload: { email: u.email }, headers: { origin: TEST_ORIGIN } });
      expect(r.statusCode).toBe(200);
    } finally { await closeApp(dev, { keepDb: true }); }
  });

  it('giriş sonrası me döner; çerez HttpOnly + SameSite=Lax; auth.login denetimi', async () => {
    const u = await createUser(db, { role: 'user', displayName: 'Ali Kullanıcı' });
    const r = await devLogin(u.email.toUpperCase());
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.user).toEqual({ id: u.id, email: u.email, displayName: 'Ali Kullanıcı', role: 'user', scope: { all: true } });
    expect(typeof body.csrf).toBe('string');
    const line = setCookieLine(r, 'os_session')!;
    expect(line).toMatch(/HttpOnly/i);
    expect(line).toMatch(/SameSite=Lax/i);
    expect(line).toMatch(/Path=\//);
    expect(line).not.toMatch(/Secure/i);
    const token = cookieOf(r, 'os_session')!;
    const m = await me(`os_session=${token}`);
    expect(m.statusCode).toBe(200);
    expect(m.json()).toEqual({ user: body.user, csrf: body.csrf });
    // belirteç veritabanında düz değil, özetiyle saklanır
    expect((await db.query('select 1 from sessions where token_hash = $1', [token])).rowCount).toBe(0);
    const a = await auditRows('auth.login');
    expect(a).toHaveLength(1);
    expect(a[0]!.actor_id).toBe(u.id);
    expect(a[0]!.detail).toEqual({ method: 'dev' });
    const last = (await db.query<{ last_login_at: Date | null }>('select last_login_at from users where id = $1', [u.id])).rows[0]!;
    expect(last.last_login_at).not.toBeNull();
  });

  it('cookieSecure iken çerez Secure', async () => {
    const sec = await makeApp({ db, config: { cookieSecure: true } });
    try {
      const u = await createUser(db);
      const r = await sec.app.inject({ method: 'POST', url: '/api/auth/dev-login', payload: { email: u.email }, headers: { origin: TEST_ORIGIN } });
      expect(setCookieLine(r, 'os_session')).toMatch(/Secure/);
    } finally { await closeApp(sec, { keepDb: true }); }
  });

  it('bilinmeyen e-posta ve pasif kullanıcı 401; kullanıcı oluşturulmaz', async () => {
    const before = Number((await db.query<{ n: string }>('select count(*) n from users')).rows[0]!.n);
    const r = await devLogin(`yok@${TEST_EMAIL_DOMAIN}`);
    expect(r.statusCode).toBe(401);
    expect(cookieOf(r, 'os_session')).toBeUndefined();
    const off = await createUser(db, { active: false });
    expect((await devLogin(off.email)).statusCode).toBe(401);
    expect(Number((await db.query<{ n: string }>('select count(*) n from users')).rows[0]!.n)).toBe(before + 1);
  });

  it('geçersiz gövde 400 (değer yansıtılmaz)', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/api/auth/dev-login', payload: { email: 12345678 }, headers: { origin: TEST_ORIGIN } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('validation');
    expect(r.body).not.toContain('12345678');
  });

  it('giriş öncesi çerezdeki eski oturum silinir (oturum sabitleme yok)', async () => {
    const s = await t.loginAs('user');
    const u = await createUser(db);
    // oturum varken giriş de CSRF belirteci ister
    expect((await devLogin(u.email, { origin: TEST_ORIGIN, cookie: s.cookie })).statusCode).toBe(403);
    const r = await devLogin(u.email, s.headers);
    expect(r.statusCode).toBe(200);
    expect((await me(s.cookie)).statusCode).toBe(401);
  });
});

describe('CSRF ve çıkış', () => {
  const logout = (headers: Record<string, string>) => t.app.inject({ method: 'POST', url: '/api/auth/logout', headers });

  it('CSRF başlığı yoksa POST 403', async () => {
    const s = await t.loginAs();
    const r = await logout({ cookie: s.cookie, origin: TEST_ORIGIN });
    expect(r.statusCode).toBe(403);
    expect(r.json()).toEqual({ error: 'csrf' });
    expect((await me(s.cookie)).statusCode).toBe(200);
  });

  it('yanlış CSRF belirteci 403', async () => {
    const s = await t.loginAs();
    expect((await logout({ ...s.headers, 'x-csrf-token': `${s.csrf.slice(0, -1)}x` })).statusCode).toBe(403);
    expect((await logout({ ...s.headers, 'x-csrf-token': 'kisa' })).statusCode).toBe(403);
  });

  it('yanlış ya da eksik Origin 403', async () => {
    const s = await t.loginAs();
    expect((await logout({ ...s.headers, origin: 'https://saldirgan.example' })).statusCode).toBe(403);
    expect((await logout({ ...s.headers, origin: 'http://localhost:4380' })).statusCode).toBe(403);
    const { origin: _o, ...noOrigin } = s.headers;
    expect((await logout(noOrigin)).statusCode).toBe(403);
    expect((await me(s.cookie)).statusCode).toBe(200);
  });

  it('oturumsuz durum değiştiren istek de Origin ister', async () => {
    const u = await createUser(db);
    expect((await devLogin(u.email, {})).statusCode).toBe(403);
    expect((await devLogin(u.email, { origin: 'https://saldirgan.example' })).statusCode).toBe(403);
  });

  it('doğru başlıklarla çıkış: oturum satırı silinir, çerez temizlenir, auth.logout denetimi', async () => {
    const s = await t.loginAs();
    const r = await logout(s.headers);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true });
    expect(setCookieLine(r, 'os_session')).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/);
    expect((await me(s.cookie)).statusCode).toBe(401);
    expect(Number((await db.query<{ n: string }>('select count(*) n from sessions where user_id = $1', [s.userId])).rows[0]!.n)).toBe(0);
    const a = await auditRows('auth.logout');
    expect(a.map((x) => x.actor_id)).toEqual([s.userId]);
  });

  it('yüzde kodlu yol CSRF denetimini atlatamaz', async () => {
    const s = await t.loginAs();
    for (const url of ['/%61pi/auth/logout', '/%61%70%69/auth/logout', '/api/auth/%6cogout']) {
      const r = await t.app.inject({ method: 'POST', url, headers: { cookie: s.cookie } });
      expect([403, 404]).toContain(r.statusCode);
    }
    expect((await me(s.cookie)).statusCode).toBe(200);
  });

  it('oturumsuz çıkış 401', async () => {
    expect((await logout({ origin: TEST_ORIGIN })).statusCode).toBe(401);
  });
});

describe('oturum süreleri ve hesap durumu', () => {
  it('31 dk boşta kalan oturum 401 ve satırı silinir', async () => {
    const s = await t.loginAs();
    await db.query(`update sessions set last_seen_at = now() - interval '31 minutes' where user_id = $1`, [s.userId]);
    expect((await me(s.cookie)).statusCode).toBe(401);
    expect((await db.query('select 1 from sessions where user_id = $1', [s.userId])).rowCount).toBe(0);
  });

  it('29 dk boşta kalan oturum geçerli; last_seen_at güncellenir', async () => {
    const s = await t.loginAs();
    await db.query(`update sessions set last_seen_at = now() - interval '29 minutes' where user_id = $1`, [s.userId]);
    expect((await me(s.cookie)).statusCode).toBe(200);
    const r = (await db.query<{ idle: number }>(`select extract(epoch from now() - last_seen_at)::int idle from sessions where user_id = $1`, [s.userId])).rows[0]!;
    expect(r.idle).toBeLessThan(5);
  });

  it('last_seen_at dakikada en çok bir kez yazılır', async () => {
    const s = await t.loginAs();
    await db.query(`update sessions set last_seen_at = now() - interval '20 seconds' where user_id = $1`, [s.userId]);
    const before = (await db.query<{ t: Date }>('select last_seen_at t from sessions where user_id = $1', [s.userId])).rows[0]!.t;
    expect((await me(s.cookie)).statusCode).toBe(200);
    const after = (await db.query<{ t: Date }>('select last_seen_at t from sessions where user_id = $1', [s.userId])).rows[0]!.t;
    expect(after.getTime()).toBe(before.getTime());
  });

  it('12 saat mutlak süre dolunca 401', async () => {
    const s = await t.loginAs();
    const exp = (await db.query<{ h: number }>(`select round(extract(epoch from expires_at - created_at) / 3600)::int h from sessions where user_id = $1`, [s.userId])).rows[0]!;
    expect(exp.h).toBe(12);
    await db.query(`update sessions set expires_at = now() - interval '1 second' where user_id = $1`, [s.userId]);
    expect((await me(s.cookie)).statusCode).toBe(401);
  });

  it('pasifleştirilen kullanıcının açık oturumu bir sonraki istekte 401', async () => {
    const s = await t.loginAs('admin');
    expect((await me(s.cookie)).statusCode).toBe(200);
    await db.query('update users set active = false where id = $1', [s.userId]);
    expect((await me(s.cookie)).statusCode).toBe(401);
  });

  it('rol değişikliği bir sonraki istekte geçerli', async () => {
    const s = await t.loginAs('admin');
    await db.query(`update users set role = 'user' where id = $1`, [s.userId]);
    expect((await me(s.cookie)).json().user.role).toBe('user');
  });
});

describe('yetki korumaları: requireUser / requireAdmin', () => {
  beforeEach(() => {
    t.app.get('/api/__t/user', async (req) => ({ id: requireUser(req).id }));
    t.app.post('/api/__t/admin', async (req) => ({ id: requireAdmin(req).id }));
  });

  it('oturumsuz 401, user 403, admin 200', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/api/__t/user' })).statusCode).toBe(401);
    expect((await t.app.inject({ method: 'POST', url: '/api/__t/admin', headers: { origin: TEST_ORIGIN } })).statusCode).toBe(401);
    const u = await t.loginAs('user');
    expect((await t.app.inject({ method: 'GET', url: '/api/__t/user', headers: { cookie: u.cookie } })).json()).toEqual({ id: u.userId });
    const f = await t.app.inject({ method: 'POST', url: '/api/__t/admin', headers: u.headers });
    expect(f.statusCode).toBe(403);
    expect(f.json()).toEqual({ error: 'forbidden' });
    const a = await t.loginAs('admin');
    expect((await t.app.inject({ method: 'POST', url: '/api/__t/admin', headers: a.headers })).json()).toEqual({ id: a.userId });
  });
});

describe('Entra ID girişi (sahte OIDC; gerçek Entra değil)', () => {
  // Kontrolcü kararı (Task 6'dan taşınan, Task 9'da uygulandı): tarayıcı tam sayfa dönüşte JSON değil giriş ekranını
  // görür. Ret (403 nedenleri) → /giris?hata=yetkisiz; geçersiz dönüş (eski 400) → /giris?hata=giris.
  const expectDenied = (r: { statusCode: number; headers: Record<string, unknown> }) => {
    expect(r.statusCode).toBe(302);
    expect(r.headers.location).toBe('/giris?hata=yetkisiz');
  };
  const expectFailed = (r: { statusCode: number; headers: Record<string, unknown> }) => {
    expect(r.statusCode).toBe(302);
    expect(r.headers.location).toBe('/giris?hata=giris');
  };

  async function flow(claims: Record<string, unknown>, o: { tamperState?: boolean; dropCookie?: boolean } = {}) {
    const start = await t.app.inject({ method: 'GET', url: '/api/auth/entra/start' });
    expect(start.statusCode).toBe(302);
    const loc = String(start.headers.location);
    const flowCookie = cookieOf(start, 'os_oidc');
    const { code, state, params } = oidc.authorize(loc, claims);
    const qState = o.tamperState ? `${state}x` : state;
    const cb = await t.app.inject({
      method: 'GET',
      url: `/api/auth/entra/callback?code=${code}&state=${encodeURIComponent(qState)}`,
      headers: o.dropCookie || !flowCookie ? {} : { cookie: `os_oidc=${flowCookie}` },
    });
    return { start, loc, params, cb, code, state, flowCookie };
  }
  const member = (oid: string, extra: Record<string, unknown> = {}) => ({ oid, tid: TEST_TENANT, name: 'Entra Kişi', ...extra });

  it('başlangıç: dizine özgü uç, code + PKCE S256, nonce, state çerezi', async () => {
    const { loc, params, start } = await flow(member('oid-x'));
    expect(loc.startsWith(`https://login.microsoftonline.com/${TEST_TENANT}/oauth2/v2.0/authorize?`)).toBe(true);
    expect(params.get('response_type')).toBe('code');
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(params.get('code_challenge')).toBeTruthy();
    expect(params.get('nonce')).toBeTruthy();
    expect(params.get('client_id')).toBe('client-1');
    expect(params.get('redirect_uri')).toBe(`${TEST_ORIGIN}/api/auth/entra/callback`);
    expect(params.get('scope')!.split(' ')).toEqual(expect.arrayContaining(['openid', 'profile', 'email']));
    const line = setCookieLine(start, 'os_oidc')!;
    expect(line).toMatch(/HttpOnly/i);
    expect(line).toMatch(/SameSite=Lax/i);
    expect(cookieOf(start, 'os_oidc')).toBe(params.get('state'));
  });

  it('kayıtlı kullanıcı (tid, oid) girer; auth.login; durum tek kullanımlık', async () => {
    const u = await createUser(db, { oid: 'oid-ali', role: 'admin', displayName: 'Ali' });
    const { cb, code, state, flowCookie } = await flow(member('oid-ali', { preferred_username: `baska@${TEST_EMAIL_DOMAIN}` }));
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe('/');
    const token = cookieOf(cb, 'os_session')!;
    expect(token).toBeTruthy();
    expect(setCookieLine(cb, 'os_oidc')).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/);
    const m = await me(`os_session=${token}`);
    expect(m.json().user).toEqual({ id: u.id, email: u.email, displayName: 'Ali', role: 'admin', scope: { all: true } });
    const a = await auditRows('auth.login');
    expect(a).toHaveLength(1);
    expect(a[0]!.actor_id).toBe(u.id);
    expect(a[0]!.detail).toEqual({ method: 'entra' });
    expect(oidc.pkceFailures).toBe(0);
    // tekrar oynatma: aynı state/kod ikinci kez reddedilir
    const again = await t.app.inject({ method: 'GET', url: `/api/auth/entra/callback?code=${code}&state=${state}`, headers: { cookie: `os_oidc=${flowCookie}` } });
    expectFailed(again);
    expect(cookieOf(again, 'os_session')).toBeUndefined();
  });

  it('bekleyen kayıt: e-posta + tid eşleşirse oid bağlanır; sonra oid ile girer', async () => {
    const p = await createUser(db, { oid: null, email: `ilk.admin@${TEST_EMAIL_DOMAIN}`, role: 'admin', displayName: '' });
    const first = await flow(member('oid-yeni', { preferred_username: `Ilk.Admin@${TEST_EMAIL_DOMAIN.toUpperCase()}` }));
    expect(first.cb.statusCode).toBe(302);
    expect(cookieOf(first.cb, 'os_session')).toBeTruthy();
    const row = (await db.query<{ entra_oid: string; display_name: string }>('select entra_oid, display_name from users where id = $1', [p.id])).rows[0]!;
    expect(row.entra_oid).toBe('oid-yeni');
    expect(row.display_name).toBe('Entra Kişi');
    const second = await flow(member('oid-yeni', { preferred_username: `degisti@${TEST_EMAIL_DOMAIN}` }));
    expect(second.cb.statusCode).toBe(302);
    // e-posta talebiyle de eşleşir
    const p2 = await createUser(db, { oid: null, email: `ikinci@${TEST_EMAIL_DOMAIN}` });
    const third = await flow(member('oid-iki', { email: `ikinci@${TEST_EMAIL_DOMAIN}` }));
    expect(third.cb.statusCode).toBe(302);
    expect((await db.query<{ entra_oid: string }>('select entra_oid from users where id = $1', [p2.id])).rows[0]!.entra_oid).toBe('oid-iki');
  });

  it('bekleyen kayıt başka kiracıdaysa ya da oid zaten bağlıysa e-postayla bağlanmaz', async () => {
    await createUser(db, { oid: null, email: `kiraci@${TEST_EMAIL_DOMAIN}`, tid: 'baska-kiraci' });
    expectDenied((await flow(member('oid-k', { preferred_username: `kiraci@${TEST_EMAIL_DOMAIN}` }))).cb);
    const bound = await createUser(db, { oid: 'oid-asil', email: `bagli@${TEST_EMAIL_DOMAIN}` });
    const r = await flow(member('oid-sahte', { preferred_username: `bagli@${TEST_EMAIL_DOMAIN}` }));
    expectDenied(r.cb);
    expect((await db.query<{ entra_oid: string }>('select entra_oid from users where id = $1', [bound.id])).rows[0]!.entra_oid).toBe('oid-asil');
  });

  it('bağlamada tekillik çakışması (23505) 500 değil, ret', async () => {
    // Eşzamanlı ilk girişte (tid, oid) arama ile bağlama arasında başka satıra yazılabilir: bağlama 23505 verir.
    const p = await createUser(db, { oid: null, email: `yaris@${TEST_EMAIL_DOMAIN}` });
    const racing = {
      query: async (sql: string, params?: unknown[]) => {
        if (sql.startsWith('update users set entra_oid')) throw Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
        return db.query(sql, params);
      },
    } as unknown as Db;
    const issuer = `https://login.microsoftonline.com/${TEST_TENANT}/v2.0`;
    const r = await resolveEntraUser(racing, { tid: TEST_TENANT, oid: 'oid-yaris', preferred_username: `yaris@${TEST_EMAIL_DOMAIN}` }, TEST_TENANT, issuer);
    expect(r).toEqual({ ok: false, status: 403, reason: 'unknown', tid: TEST_TENANT, oid: 'oid-yaris' });
    expect((await db.query<{ entra_oid: string | null }>('select entra_oid from users where id = $1', [p.id])).rows[0]!.entra_oid).toBeNull();
    // başka hatalar yutulmaz
    const broken = { query: async (sql: string, params?: unknown[]) => {
      if (sql.startsWith('update users set entra_oid')) throw Object.assign(new Error('bağlantı koptu'), { code: '08006' });
      return db.query(sql, params);
    } } as unknown as Db;
    await expect(resolveEntraUser(broken, { tid: TEST_TENANT, oid: 'oid-yaris', preferred_username: `yaris@${TEST_EMAIL_DOMAIN}` }, TEST_TENANT, issuer)).rejects.toThrow(/bağlantı/);
  });

  it('kayıtsız oid reddedilir (hata=yetkisiz) + auth.denied (yalnız tid, oid; jeton yok)', async () => {
    const { cb } = await flow(member('oid-kayitsiz', { preferred_username: `kimse@${TEST_EMAIL_DOMAIN}` }));
    expectDenied(cb);
    expect(cookieOf(cb, 'os_session')).toBeUndefined();
    const a = await auditRows('auth.denied');
    expect(a).toHaveLength(1);
    expect(a[0]!.actor_id).toBeNull();
    expect(a[0]!.detail).toEqual({ tid: TEST_TENANT, oid: 'oid-kayitsiz' });
    expect(JSON.stringify(a)).not.toMatch(/eyJ|kimse@/);
  });

  it('farklı tid reddedilir', async () => {
    await createUser(db, { oid: 'oid-ali' });
    const { cb } = await flow({ oid: 'oid-ali', tid: '00000000-0000-0000-0000-00000000dead' });
    expectDenied(cb);
    expect(cookieOf(cb, 'os_session')).toBeUndefined();
    expect((await auditRows('auth.denied'))[0]!.detail).toEqual({ tid: '00000000-0000-0000-0000-00000000dead', oid: 'oid-ali' });
    // o kiracıyla kayıtlı bir satır olsa bile yapılandırılmış kiracı dışı reddedilir
    await createUser(db, { oid: 'oid-dis', tid: '00000000-0000-0000-0000-00000000dead' });
    const other = await flow({ oid: 'oid-dis', tid: '00000000-0000-0000-0000-00000000dead' });
    expectDenied(other.cb);
    expect(cookieOf(other.cb, 'os_session')).toBeUndefined();
  });

  it('konuk hesaplar reddedilir (acct=1 ya da farklı idp)', async () => {
    await createUser(db, { oid: 'oid-konuk' });
    expectDenied((await flow(member('oid-konuk', { acct: 1 }))).cb);
    expectDenied((await flow(member('oid-konuk', { idp: 'https://sts.windows.net/baska-kiraci/' }))).cb);
    expectDenied((await flow(member('oid-konuk', { idp: 'live.com' }))).cb);
    // kendi kiracısının idp değeri kabul
    expect((await flow(member('oid-konuk', { idp: `https://sts.windows.net/${TEST_TENANT}/` }))).cb.statusCode).toBe(302);
    expect((await flow(member('oid-konuk', { acct: 0 }))).cb.statusCode).toBe(302);
  });

  it('pasif kullanıcı reddedilir', async () => {
    await createUser(db, { oid: 'oid-pasif', active: false });
    const { cb } = await flow(member('oid-pasif'));
    expectDenied(cb);
    expect(cookieOf(cb, 'os_session')).toBeUndefined();
  });

  it('state uyuşmazlığı ya da eksik state çerezi reddedilir', async () => {
    await createUser(db, { oid: 'oid-ali' });
    const calls = oidc.tokenCalls;
    const bad = await flow(member('oid-ali'), { tamperState: true });
    expectFailed(bad.cb);
    expect(cookieOf(bad.cb, 'os_session')).toBeUndefined();
    const noCookie = await flow(member('oid-ali'), { dropCookie: true });
    expectFailed(noCookie.cb);
    expect(cookieOf(noCookie.cb, 'os_session')).toBeUndefined();
    // kod jetona hiç çevrilmedi
    expect(oidc.tokenCalls).toBe(calls);
  });

  it('sağlayıcının hata dönüşü (error=access_denied) giriş ekranına hata=giris ile döner', async () => {
    const start = await t.app.inject({ method: 'GET', url: '/api/auth/entra/start' });
    const state = cookieOf(start, 'os_oidc')!;
    const r = await t.app.inject({ method: 'GET', url: `/api/auth/entra/callback?error=access_denied&state=${state}`, headers: { cookie: `os_oidc=${state}` } });
    expectFailed(r);
    expect(cookieOf(r, 'os_session')).toBeUndefined();
  });

  it('dönüşte sağlayıcıya ulaşılamazsa (entra_unavailable) JSON değil, giriş ekranına hata=giris', async () => {
    const down = await makeApp({ db, oidcFetch: (async () => { throw new Error('ağ yok'); }) as typeof fetch });
    try {
      await db.query(`insert into oidc_flows(state, nonce, verifier, expires_at) values ($1, 'n', 'v', now() + interval '5 minutes')`, ['durum-ulasilamaz']);
      const r = await down.app.inject({ method: 'GET', url: '/api/auth/entra/callback?code=k&state=durum-ulasilamaz', headers: { cookie: 'os_oidc=durum-ulasilamaz' } });
      expectFailed(r);
      expect(cookieOf(r, 'os_session')).toBeUndefined();
    } finally { await closeApp(down, { keepDb: true }); }
  });

  // Kontrolcü kararı (Task 9 incelemesi öncesi): başlangıç da tam sayfa gezinmedir; tarayıcıya ham JSON kodu
  // gösterilmez. Eski beklenti 503 + {error:'entra_not_configured'} idi; artık giriş ekranına hata=entra_yok.
  it('Entra yapılandırılmamışsa başlangıç JSON değil, giriş ekranına hata=entra_yok', async () => {
    const off = await makeApp({ db, config: { entra: null } });
    try {
      const r = await off.app.inject({ method: 'GET', url: '/api/auth/entra/start' });
      expect(r.statusCode).toBe(302);
      expect(r.headers.location).toBe('/giris?hata=entra_yok');
      expect(cookieOf(r, 'os_oidc')).toBeUndefined();
    } finally { await closeApp(off, { keepDb: true }); }
  });

  it('başlangıçta sağlayıcıya ulaşılamazsa (keşif hatası) JSON değil, giriş ekranına hata=giris', async () => {
    const down = await makeApp({ db, oidcFetch: (async () => { throw new Error('ağ yok'); }) as typeof fetch });
    try {
      const before = Number((await db.query<{ n: number }>('select count(*)::int as n from oidc_flows')).rows[0]!.n);
      const r = await down.app.inject({ method: 'GET', url: '/api/auth/entra/start' });
      expect(r.statusCode).toBe(302);
      expect(r.headers.location).toBe('/giris?hata=giris');
      expect(cookieOf(r, 'os_oidc')).toBeUndefined();
      expect(Number((await db.query<{ n: number }>('select count(*)::int as n from oidc_flows')).rows[0]!.n)).toBe(before);
    } finally { await closeApp(down, { keepDb: true }); }
  });
});
