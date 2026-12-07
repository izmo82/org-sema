// Sayı, para, yüzde ve tarih biçimleme (tr-TR). Para her yerde kuruş tamsayı; efor baz puan (10000 = %100).
// Geçersiz girdide değer sızdırmadan tire döner (değer hata iletisine ya da günlüğe yazılmaz).
import { t } from './i18n/tr.ts';

const EMPTY = '—';
const NBSP = ' ';

const moneyFmt = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
const compactFmt = new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 });
const pctFmt = new Intl.NumberFormat('tr-TR', { style: 'percent', maximumFractionDigits: 2 });
const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

/** 'YYYY-MM-DD' (ya da tam ISO) → takvim günü; saat dilimi kayması yok. */
function parseDay(iso: string): { y: number; m: number; d: number } | null {
  const mt = ISO_DATE.exec(iso);
  if (!mt) return null;
  const y = Number(mt[1]);
  const m = Number(mt[2]);
  const d = Number(mt[3]);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  return { y, m, d };
}

export const fmt = {
  /** 1_227_500 → "₺12.275,00" */
  money(kurus: number): string {
    if (!Number.isSafeInteger(kurus)) return EMPTY;
    return moneyFmt.format(kurus / 100);
  },
  /** 14_748_052 → "147,5 B ₺"; 147_480_000 → "1,5 Mn ₺" (bölünmez boşluklarla). */
  moneyCompact(kurus: number): string {
    if (!Number.isSafeInteger(kurus)) return EMPTY;
    return `${compactFmt.format(kurus / 100)}${NBSP}₺`;
  },
  /** 3334 → "%33,34" */
  pct(bp: number): string {
    if (!Number.isSafeInteger(bp)) return EMPTY;
    return pctFmt.format(bp / 10000);
  },
  /** '2019-03-01' → "1 Mart 2019" */
  date(iso: string): string {
    const p = parseDay(iso);
    return p ? dateFmt.format(new Date(Date.UTC(p.y, p.m - 1, p.d))) : EMPTY;
  },
  /** Kıdem: ('2019-03-01', 2026-12-07) → "7 yıl 9 ay". Ay, başlangıç gününe gelince dolar. */
  tenure(iso: string, now: Date = new Date()): string {
    const p = parseDay(iso);
    if (!p || Number.isNaN(now.getTime())) return EMPTY;
    const ny = now.getUTCFullYear();
    const nm = now.getUTCMonth() + 1;
    const nd = now.getUTCDate();
    let months = (ny - p.y) * 12 + (nm - p.m);
    if (nd < p.d) months -= 1;
    const started = ny > p.y || (ny === p.y && (nm > p.m || (nm === p.m && nd >= p.d)));
    if (!started) return t('fmt.tenureNotStarted');
    if (months <= 0) return t('fmt.tenureUnderMonth');
    const y = Math.floor(months / 12);
    const m = months % 12;
    if (y === 0) return t('fmt.months', { n: m });
    if (m === 0) return t('fmt.years', { n: y });
    return t('fmt.yearsMonths', { y, m });
  },
};
