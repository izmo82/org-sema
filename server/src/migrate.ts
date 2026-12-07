// Sıralı SQL migration uygulayıcı: pnpm db:migrate
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';
import { assertOrgDb } from './db.ts';
import { loadConfig } from './config.ts';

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
  const applied = await migrate(loadConfig().databaseUrl);
  console.log(applied.length ? `uygulandı: ${applied.join(', ')}` : 'güncel');
}
