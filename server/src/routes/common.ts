// Rota modüllerinin ortak parçaları: kimlik/tarih şemaları, alan hata kodu eşlemesi, canlı yazma kalıbı.
import type { OpError, OrgState } from '@os/domain';
import { z } from 'zod';
import { audit, type AuditEntry } from '../audit.ts';
import { withTx } from '../db.ts';
import { AppError, notFound } from '../errors.ts';
import { bumpVersion, loadLive, lockOrg, persistStateDiff } from '../repo/org.ts';
import type { AppCtx } from './context.ts';

/** Veritabanı kimlikleri uuid (pg `uuid`); biçimsiz kimlik 400 olur, veritabanına ulaşmaz. */
export const idSchema = z.guid();
export const idParams = z.strictObject({ id: idSchema });

/** YYYY-MM-DD ve takvimde gerçekten var olan gün. */
export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const [y, m, d] = s.split('-').map(Number) as [number, number, number];
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }, 'invalid date');

export const nameText = z.string().trim().min(1).max(200);
export const shortText = z.string().trim().max(200);
export const longText = z.string().trim().max(2000);

/** Alan işlem hatası → HTTP: bulunamadı 404; geçersiz hedef/efor 400; ayrılmış/yinelenen/döngü 409. */
export function opError(e: OpError): AppError {
  if (e === 'notFound') return notFound();
  if (e === 'invalidTarget' || e === 'effortSum') return new AppError(400, e);
  return new AppError(409, e);
}

/** Sorumlu kişi alanı: null serbest; kişi yoksa 400 invalidTarget, ayrılmışsa 409 inactive. */
export function checkHead(s: OrgState, id: string | null | undefined): void {
  if (id === null || id === undefined) return;
  const p = s.people.find((x) => x.id === id);
  if (!p) throw new AppError(400, 'invalidTarget');
  if (!p.active) throw new AppError(409, 'inactive');
}

const isUniqueViolation = (e: unknown) => (e as { code?: unknown }).code === '23505';

export interface LiveChange<T> {
  /** Değiştirilmiş kopya (`live` üzerinde structuredClone ile). */
  after: OrgState;
  /** Ayrılış tarihi (active → false olan kişiler için). */
  leftAt?: string;
  audit: Omit<AuditEntry, 'actorId'>;
  result: T;
}

/**
 * Canlı doğrudan düzeltme: tek transaction'da org_meta kilidi → canlıyı oku → değişikliği hesapla → yalnız farkı yaz →
 * sürüm + 1 → denetim. Fark yoksa sürüm artmaz, denetim yazılmaz. Benzersizlik ihlali (ör. sicil) 409 duplicate.
 */
export async function liveWrite<T>(
  ctx: AppCtx, actorId: string, change: (live: OrgState) => LiveChange<T> | Promise<LiveChange<T>>,
): Promise<{ result: T; version: number }> {
  try {
    return await withTx(ctx.db, async (c) => {
      const version = await lockOrg(c);
      const live = await loadLive(c, ctx.config.payEncKey);
      const ch = await change(live);
      const n = await persistStateDiff(c, live, ch.after, ctx.config.payEncKey, { leftAt: ch.leftAt });
      if (n.inserted + n.updated + n.deleted === 0) return { result: ch.result, version };
      const v = await bumpVersion(c);
      await audit(c, { ...ch.audit, actorId });
      return { result: ch.result, version: v };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError(409, 'duplicate');
    throw e;
  }
}

/** Değişen alanların önce/sonra hali (yalnız verilen anahtarlar; maaş alanı verilmez). */
export function fieldDiff<T extends object>(before: T, after: T, keys: readonly (keyof T)[]): { before: Partial<T>; after: Partial<T> } {
  const b: Partial<T> = {};
  const a: Partial<T> = {};
  for (const k of keys) {
    if (before[k] !== after[k]) {
      b[k] = before[k];
      a[k] = after[k];
    }
  }
  return { before: b, after: a };
}
