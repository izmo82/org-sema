// YALNIZ geliştirme/test: e-postayla mevcut, aktif kullanıcıya oturum açar. Kullanıcı oluşturmaz.
// Rota yalnız config.env development|test iken kaydedilir; üretimde uç yoktur (404).
import type { Id } from '@os/domain';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { Db } from '../db.ts';

export const devLoginBody = z.object({ email: z.string().trim().min(3).max(320) }).strict();

export function devLoginEnabled(config: Config): boolean {
  return config.env === 'development' || config.env === 'test';
}

/** Aktif kullanıcının kimliği; yoksa ya da pasifse null. */
export async function findDevUser(db: Db, email: string): Promise<Id | null> {
  const { rows } = await db.query<{ id: string }>('select id from users where lower(email) = lower($1) and active', [email]);
  return rows[0]?.id ?? null;
}
