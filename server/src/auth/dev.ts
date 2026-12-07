// YALNIZ geliştirme/test: e-postayla mevcut, aktif kullanıcıya oturum açar. Kullanıcı oluşturmaz.
// Rota yalnız config.env development|test iken kaydedilir; üretimde uç yoktur (404).
import type { Id } from '@os/domain';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { Db } from '../db.ts';

export const devLoginBody = z.object({ email: z.string().trim().min(3).max(320) }).strict();

/** publicUrl yerel döngü adresi mi (localhost, 127.0.0.0/8, ::1). */
export function isLoopbackUrl(url: string): boolean {
  let host: string;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return false; }
  return host === 'localhost' || host === '[::1]' || /^127(\.\d{1,3}){3}$/.test(host);
}

/**
 * Üç koşul birlikte: açıkça verilmiş NODE_ENV development|test, türetilmiş env development|test (production
 * geçersiz kılması da kapatır) ve publicUrl yerel döngü adresi. Biri eksikse rota hiç kaydedilmez (404).
 */
export function devLoginEnabled(config: Config): boolean {
  return config.devLoginAllowed
    && (config.env === 'development' || config.env === 'test')
    && isLoopbackUrl(config.publicUrl);
}

/** Aktif kullanıcının kimliği; yoksa ya da pasifse null. */
export async function findDevUser(db: Db, email: string): Promise<Id | null> {
  const { rows } = await db.query<{ id: string }>('select id from users where lower(email) = lower($1) and active', [email]);
  return rows[0]?.id ?? null;
}
