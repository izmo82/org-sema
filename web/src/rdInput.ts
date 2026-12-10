// ARGE süresi (%) alanı: Türkçe yüzde girişi ↔ baz puan (%100 = 10000). Efordan ayrı bir oran; en çok bir ondalık
// (ör. "12,5"), 0–100. Hata değeri tr.ts anahtarıdır; girilen değer hiçbir iletiye ya da günlüğe yazılmaz.
import type { TrKey } from './i18n/tr.ts';

const RD_INPUT = /^(\d{1,3})(?:[.,](\d))?$/;

/** "" → null (girilmemiş), "12,5" → 1250, "100" → 10000; 100 üstü, negatif, iki ondalık ya da harf → 'invalid'. */
export function parseRdInput(s: string): number | null | 'invalid' {
  let v = s.trim();
  if (v === '') return null;
  if (v.startsWith('%')) v = v.slice(1).trim();
  else if (v.endsWith('%')) v = v.slice(0, -1).trim();
  const m = RD_INPUT.exec(v);
  if (!m) return 'invalid';
  const bp = Number(m[1]) * 100 + Number(m[2] ?? '0') * 10;
  return bp <= 10000 ? bp : 'invalid';
}

/**
 * Alan metni: 4000 → "40", 1250 → "12,5", 0 → "0". Excel'den iki ondalıkla gelmiş bir değer (1255) olduğu gibi
 * gösterilir ("12,55"); alana dokunulmadıkça değişiklik sayılmaz (rdChange).
 */
export function formatRdInput(bp: number): string {
  const whole = Math.floor(bp / 100);
  const frac = bp % 100;
  if (frac === 0) return String(whole);
  return `${whole},${String(frac).padStart(2, '0').replace(/0$/, '')}`;
}

/**
 * Düzenleme penceresi: alandaki metin kayıtlı değerden farklıysa yeni bp (PATCH gövdesine girer), aynıysa undefined.
 * Boş alan %0 sayılır (ARGE oranı girilmemiş kişi %0).
 */
export function rdChange(text: string, currentBp: number): { rdBp: number | undefined; error: TrKey | undefined } {
  if (text.trim() === formatRdInput(currentBp)) return { rdBp: undefined, error: undefined };
  const v = parseRdInput(text);
  if (v === 'invalid') return { rdBp: undefined, error: 'rd.invalid' };
  const bp = v ?? 0;
  return { rdBp: bp === currentBp ? undefined : bp, error: undefined };
}

/**
 * İşe giriş toplamı (Kural A, 2026-12-10): kişi kadro hastanesine ARGE'den kalan payla yazılır (sunucu varsayılanı).
 * ARGE > 0 ve geçerliyse { kadro payı, ARGE } (ipucu "kadro %60 + ARGE %40 = %100"); değilse null (eski ipucu).
 */
export function hireRdSplit(text: string): { payrollBp: number; rdBp: number } | null {
  const v = parseRdInput(text);
  if (v === null || v === 'invalid' || v === 0) return null;
  return { payrollBp: 10000 - v, rdBp: v };
}
