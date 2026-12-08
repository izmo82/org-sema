// Sıralı SQL migration uygulayıcı: pnpm db:migrate
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';
import { assertOrgDb, type Queryable } from './db.ts';
import { loadConfig } from './config.ts';

/** 007_app_role.sql'in açtığı en az yetkili grup rolü (NOLOGIN). */
export const APP_DB_ROLE = 'org_sema_rw';
/** API'nin bağlandığı giriş (DATABASE-URL). Yalnız `org_sema_rw` üyesi; tablo sahibi ve yönetici değil. */
export const APP_DB_LOGIN = 'org_sema_app';
const MIN_APP_PASSWORD = 24;

/**
 * `org_sema_app` girişini açar (yoksa) ve parolasını verilen değere eşitler; `org_sema_rw` üyeliğini garanti eder.
 * Yönetici girişiyle, migration'lardan sonra çalışır (Azure'da migrate işi, `APP_DB_PASSWORD` Key Vault'tan). Parola
 * hiçbir iletiye ya da günlüğe yazılmaz. Çağıran transaction açmalıdır (rol işlemleri geri alınabilir).
 */
export async function ensureAppLogin(c: Queryable & { escapeLiteral(s: string): string }, password: string): Promise<'created' | 'updated'> {
  if (password.length < MIN_APP_PASSWORD) throw new Error(`APP_DB_PASSWORD en az ${MIN_APP_PASSWORD} karakter olmalı`);
  if (password.includes('\0')) throw new Error('APP_DB_PASSWORD geçersiz karakter içeriyor');
  const exists = (await c.query('select 1 from pg_roles where rolname = $1', [APP_DB_LOGIN])).rowCount === 1;
  // Varsayılanlar: NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT. Azure'da yönetici süper kullanıcı değildir; bu öznitelikler
  // ALTER'da yeniden yazılmaz (yalnız süper kullanıcı SUPERUSER özniteliğine dokunabilir).
  if (!exists) await c.query(`create role ${APP_DB_LOGIN} login`);
  // CREATE/ALTER ROLE bağlama parametresi almaz: değer sürücünün kaçışıyla tek tırnaklı sabit olur.
  await c.query(`alter role ${APP_DB_LOGIN} with login password ${c.escapeLiteral(password)}`);
  await c.query(`grant ${APP_DB_ROLE} to ${APP_DB_LOGIN}`);
  return exists ? 'updated' : 'created';
}

/** Komut satırı hedefi: DATABASE_URL (Azure migrate işinde yönetici adresi) yoksa yapılandırmanın adresi. */
export function migrateTarget(env: NodeJS.ProcessEnv, fallbackUrl: () => string): { url: string; appPassword: string | null } {
  const url = env.DATABASE_URL?.trim() || fallbackUrl();
  const pw = env.APP_DB_PASSWORD ?? '';
  return { url, appPassword: pw === '' ? null : pw };
}

/** Uygulanan dosya adlarını döner; güncelse []. Eşzamanlı çalıştırmalar danışma kilidiyle sıralanır. */
export async function migrate(url: string): Promise<string[]> {
  assertOrgDb(url);
  const dir = join(import.meta.dirname, '../migrations');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const applied: string[] = [];
  try {
    await client.query('select pg_advisory_lock(7204138)');
    await client.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
    const done = new Set((await client.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name));
    for (const f of (await readdir(dir)).filter((x) => x.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      const sql = await readFile(join(dir, f), 'utf8');
      await client.query('begin');
      try {
        await client.query(sql);
        await client.query('insert into schema_migrations(name) values ($1)', [f]);
        await client.query('commit');
        applied.push(f);
      } catch (err) {
        await client.query('rollback');
        throw new Error(`${f}: ${(err as Error).message}`);
      }
    }
  } finally {
    await client.query('select pg_advisory_unlock(7204138)').catch(() => {});
    await client.end();
  }
  return applied;
}

if (import.meta.main) {
  // Migrate işi yalnız yönetici adresini ve uygulama giriş parolasını alır (PAY_ENC_KEY, Entra sırrı gerekmez).
  const { url, appPassword } = migrateTarget(process.env, () => loadConfig().databaseUrl);
  const applied = await migrate(url);
  console.log(applied.length ? `uygulandı: ${applied.join(', ')}` : 'güncel');
  if (appPassword !== null) {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
      await client.query('begin');
      const r = await ensureAppLogin(client, appPassword);
      await client.query('commit');
      console.log(`${APP_DB_LOGIN} girişi ${r === 'created' ? 'açıldı' : 'güncellendi'} (${APP_DB_ROLE} üyesi)`);
    } catch (err) {
      await client.query('rollback').catch(() => {});
      throw new Error(`${APP_DB_LOGIN} girişi ayarlanamadı: ${(err as Error).message}`);
    } finally {
      await client.end();
    }
  }
}
