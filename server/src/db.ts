import pg from 'pg';

// bigint ve numeric JS sayısı; date düz 'YYYY-MM-DD' metni (saat dilimi kayması olmasın).
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => parseFloat(v));
pg.types.setTypeParser(1082, (v) => v);

export type Db = pg.Pool;
export type Queryable = Pick<pg.PoolClient, 'query'>;

export function createDb(url: string, max = 10): Db {
  return new pg.Pool({ connectionString: url, max });
}

/** Tek transaction: hata olursa geri alınır, bağlantı havuza döner. */
export async function withTx<T>(db: Db, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await db.connect();
  try {
    await c.query('begin');
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (err) {
    await c.query('rollback').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}

/** Güvenlik: yalnız bu projenin veritabanları; başka veritabanlarına asla bağlanılmaz. */
export function assertOrgDb(url: string, opts: { test?: boolean } = {}): void {
  const name = /^[a-z]+:\/\/[^/]*\/([^/?]+)/.exec(url)?.[1] ?? '';
  if (!/^org_sema(_test)?$/.test(name)) throw new Error(`Yanlış veritabanı: ${name}`);
  if (opts.test && name !== 'org_sema_test') throw new Error('Testler yalnız org_sema_test kullanır');
}
